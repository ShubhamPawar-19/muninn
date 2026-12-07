
"use client";

import { useState } from "react";

type Message = {
  id: number;
  role: "user" | "assistant";
  content: string;
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const content = input.trim();

    if (!content || loading) return;

    const userMessage: Message = {
      id: Date.now(),
      role: "user",
      content,
    };

    setMessages((previous) => [...previous, userMessage]);
    setInput("");
    setError("");
    setLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: content,
          conversationId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Something went wrong.");
      }

      setConversationId(data.conversationId);

      setMessages((previous) => [
        ...previous,
        {
          id: Date.now() + 1,
          role: "assistant",
          content: data.message.content,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to Muninn."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-5">

        {/* Header */}
        <header className="flex h-16 items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
              <span className="text-xl">◈</span>
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">
                Muninn
              </h1>
              <p className="text-xs text-zinc-500">
                AI Research Assistant
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-white/10 px-3 py-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="text-xs text-zinc-400">Local model</span>
          </div>
        </header>

        {/* Chat area */}
        <section className="flex flex-1 flex-col">
          <div className="flex flex-1 flex-col py-10">

            {messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-400/20 bg-indigo-500/10 text-3xl text-indigo-400">
                  ◈
                </div>

                <h2 className="text-3xl font-semibold tracking-tight">
                  Think deeper. Remember more.
                </h2>

                <p className="mt-3 max-w-md text-sm leading-6 text-zinc-500">
                  Explore ideas, investigate questions, and build on
                  what you&apos;ve researched before.
                </p>

                <div className="mt-10 grid w-full max-w-xl gap-3 sm:grid-cols-2">
                  {[
                    "Explain how vector databases work",
                    "Help me research a new technology",
                    "Compare PostgreSQL hosting options",
                    "Explore the latest AI developments",
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      onClick={() => setInput(suggestion)}
                      className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-left text-sm text-zinc-400 transition hover:border-indigo-400/40 hover:bg-white/[0.06] hover:text-white"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex gap-4 ${
                      message.role === "user"
                        ? "justify-end"
                        : "justify-start"
                    }`}
                  >
                    {message.role === "assistant" && (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
                        ◈
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-7 ${
                        message.role === "user"
                          ? "bg-indigo-600 text-white"
                          : "border border-white/10 bg-white/[0.04] text-zinc-300"
                      }`}
                    >
                      {message.content}
                    </div>
                  </div>
                ))}

                {loading && (
                  <div className="flex items-center gap-3 text-sm text-zinc-500">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
                      ◈
                    </div>
                    Muninn is thinking...
                  </div>
                )}
              </div>
            )}

          </div>

          {/* Error */}
          {error && (
            <p className="mb-3 text-center text-sm text-red-400">
              {error}
            </p>
          )}

          {/* Composer */}
          <div className="sticky bottom-0 pb-6 pt-3">
            <form
              onSubmit={sendMessage}
              className="mx-auto max-w-3xl rounded-2xl border border-white/10 bg-[#18181b] p-3 shadow-2xl"
            >
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey
                  ) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Ask Muninn anything..."
                rows={2}
                disabled={loading}
                className="w-full resize-none bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-zinc-600 disabled:opacity-50"
              />

              <div className="flex items-center justify-between border-t border-white/10 pt-3">
                <span className="text-xs text-zinc-600">
                  Shift + Enter for a new line
                </span>

                <button
                  type="submit"
                  disabled={!input.trim() || loading}
                  className="rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {loading ? "Thinking..." : "Send ↑"}
                </button>
              </div>
            </form>

            <p className="mt-3 text-center text-xs text-zinc-600">
              Muninn can make mistakes. Verify important information.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
