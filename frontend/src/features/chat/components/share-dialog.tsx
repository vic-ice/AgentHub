import { useState } from "react"
import { Check, Copy } from "lucide-react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

type ShareDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  content?: string
}

export function ShareDialog({ open, onOpenChange, content = "" }: ShareDialogProps) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState("")
  async function copy() {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setError("")
    } catch { setError("浏览器未允许复制，请选择下方文本复制。") }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Copy className="size-5" />
            分享对话内容
          </DialogTitle>
          <DialogDescription className="pt-2">
            预览当前对话并复制文本。
          </DialogDescription>
        </DialogHeader>
        <textarea readOnly aria-label="对话内容预览" className="min-h-64 max-h-96 resize-y rounded-md border border-input bg-background p-3 text-sm leading-7" value={content} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button className="workspace-primary" onClick={() => void copy()} disabled={!content}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "已复制" : "复制内容"}</button>
      </DialogContent>
    </Dialog>
  )
}
