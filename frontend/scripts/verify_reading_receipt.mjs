import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const server = await createServer({
  root: frontendRoot,
  cacheDir: path.join(frontendRoot, "node_modules/.vite-reading-receipt"),
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true },
})

try {
  const { ReadingOperationReceipt } = await server.ssrLoadModule(
    "/src/features/chat/components/reading-operation-receipt.tsx",
  )
  const render = output => renderToStaticMarkup(
    React.createElement(ReadingOperationReceipt, {
      tools: [{ id: "receipt-regression", name: "memory", output }],
    }),
  )
  for (const output of ["已更新阅读记录", "invalid JSON", JSON.stringify({
    status: "failed", reading_changes: [{ title: "必然", reading_status: "reading" }],
  })]) assert.equal(render(output), "")

  const saved = render(JSON.stringify({
    status: "committed",
    reading_changes: [{ title: "Python深度学习", reading_status: "reading", evaluation: "liked", note: "学习python" }],
  }))
  for (const label of ["阅读记录已更新", "Python深度学习", "在读", "喜欢", "学习python", "核对当前书架"])
    assert.ok(saved.includes(label), `Missing saved field ${label}`)

  const published = renderToStaticMarkup(React.createElement(ReadingOperationReceipt, {
    tools: [{ id: "summary", output: "已同步书架" }],
    publishedReceipts: [{ status: "committed", reading_changes: [{ title: "Python深度学习", reading_status: "reading", evaluation: "liked", note: "学习python" }] }],
  }))
  assert.ok(published.includes("阅读记录已更新"))
  assert.ok(published.includes("学习python"))

  const partial = render(JSON.stringify({
    status: "partial",
    reading_changes: [{ title: "必然", note: "" }],
    clarification_question: "请确认另一部作品的书名",
  }))
  for (const label of ["已保存的阅读更新", "已清空", "请确认另一部作品的书名"])
    assert.ok(partial.includes(label), `Missing partial update field ${label}`)
  console.log("verify_reading_receipt: passed")
} finally {
  await server.close()
}
