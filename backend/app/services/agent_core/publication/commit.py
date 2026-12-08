from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.chat import ChatMessage, UserInput
from app.services.agent_core.contracts import PublishedAnswer
from app.services.agent_core.publication.contracts import (
    CommittedPublication,
    ReceiptEvidenceBundle,
)
from app.services.agent_core.publication.response_view import project_external_answer_view
from app.services.agent_core.publication.graph import (
    build_turn_execution_graph,
)
from app.services.agent_core.publication.trace import (
    persist_publication_trace,
)
from app.services.agent_core.turn_contracts import TurnReceipt
from app.services.conversation import ConversationJournalService
from app.services.conversation.journal_policy import public_reading_receipts


class TurnPublicationCommitter:
    """Atomically persist one terminal Journal event and its graph trace."""

    def __init__(self, *, journal=None, trace_writer=None) -> None:
        self._journal = journal or ConversationJournalService()
        self._trace_writer = trace_writer or persist_publication_trace

    async def commit(
        self,
        db: AsyncSession,
        *,
        user_input: UserInput,
        answer: PublishedAnswer,
        turn: TurnReceipt | None,
        model_name: str,
        agent_mode: str = "controller_v1",
    ) -> CommittedPublication:
        custom_data = {
            "agent_mode": agent_mode,
            "turn_status": (
                turn.status if turn is not None else answer.status
            ),
            "publication_mode": answer.publication_mode,
            "receipt_backed": answer.receipt_backed,
            "receipt_refs": list(answer.receipt_refs),
        }
        custom_data.update(dict(answer.custom_data or {}))
        if turn is not None:
            reading_receipts = public_reading_receipts([
                action.output
                for receipt in turn.plan_receipts
                for action in receipt.actions
                if action.status == "completed" and action.operation == "remember_memory_v2"
            ])
            if reading_receipts:
                custom_data["reading_receipts"] = reading_receipts
            evidence = [
                ReceiptEvidenceBundle(plan=round_receipt.plan, receipt=round_receipt.receipt)
                for round_receipt in turn.rounds
                if round_receipt.plan is not None and round_receipt.receipt is not None
            ]
            view = project_external_answer_view(evidence, user_request=user_input.content)
            if view is not None and view.books:
                custom_data["book_recommendations"] = [book.model_dump(mode="json") for book in view.books]
        message = ChatMessage(
            type="ai",
            content=answer.content,
            request_id=user_input.request_id,
            custom_data=custom_data,
        )
        graph = build_turn_execution_graph(
            turn,
            request_id=user_input.request_id,
        )
        if answer.status == "completed":
            event = await self._journal.record_assistant_message(
                db,
                user_input=user_input,
                message=message,
            )
        elif answer.status == "clarification_required":
            event = await self._journal.record_clarification(
                db,
                user_input=user_input,
                question=answer.content,
                receipt_refs=list(answer.receipt_refs),
            )
        else:
            failure_code = str(
                (answer.custom_data or {}).get("failure_code")
                or "trusted_publication_failed"
            ).strip()[:80]
            event = await self._journal.record_turn_failed(
                db,
                user_input=user_input,
                failure_code=failure_code,
            )
        await self._trace_writer(
            db,
            user_input=user_input,
            message=message,
            graph=graph,
            model_name=model_name,
        )
        await db.commit()
        return CommittedPublication(
            message=message,
            journal_event=event,
            execution_graph=graph,
        )


__all__ = ["TurnPublicationCommitter"]
