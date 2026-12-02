import { Check, Copy } from "lucide-react";
import { type ReactNode, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import remarkGfm from "remark-gfm";

/** A fenced code block with a language label and a copy button. */
export function CodeBlock({ lang, code }: { lang?: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <div className="code-block">
      <div className="code-block-head">
        <span className="code-block-lang">{lang || "code"}</span>
        <button type="button" onClick={copy} className="code-copy press" title="Copy code">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const BASE: Components = {
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children, node }) => {
    const match = /language-(\w+)/.exec(className || "");
    const text = String(children ?? "");
    const multiline = node?.position != null && node.position.start.line !== node.position.end.line;
    if (!match && !multiline) return <code className={className}>{children}</code>;
    return <CodeBlock lang={match?.[1]} code={text.replace(/\n$/, "")} />;
  },
  table: ({ children }) => (
    <div className="table-wrap">
      <table>{children}</table>
    </div>
  ),
};

/** Markdown with styled code blocks + tables, plus optional extra component overrides
 *  (the chat passes an `a` renderer that turns [n] into citation pills). */
export function Markdown({ text, components }: { text: string; components?: Components }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]} components={components ? { ...BASE, ...components } : BASE}>
      {text}
    </ReactMarkdown>
  );
}

export function Prose({ children }: { children: ReactNode }) {
  return <div className="prose-chat">{children}</div>;
}
