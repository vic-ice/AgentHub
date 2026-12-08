import unittest

from app.schemas.chat import ChatMessage
from app.services.conversation.journal_policy import assistant_event_metadata, public_reading_receipts


class PublicReadingReceiptTests(unittest.TestCase):
    def test_saved_fields_survive_history_without_runtime_payloads(self):
        receipt = {
            "status": "committed",
            "reading_changes": [{"title": "Python深度学习", "reading_status": "reading", "evaluation": "liked", "note": "学习python", "internal_id": "private"}],
            "shelf_entries": [{"user_id": "private"}],
        }
        metadata = assistant_event_metadata(ChatMessage(type="ai", content="已保存", custom_data={"reading_receipts": [receipt]}))
        saved = metadata["chat_message"]["custom_data"]["reading_receipts"]
        self.assertEqual(saved[0]["reading_changes"][0]["note"], "学习python")
        self.assertNotIn("private", str(saved))
        self.assertEqual(public_reading_receipts([dict(receipt, status="failed")]), [])
        self.assertEqual(public_reading_receipts(None), [])
