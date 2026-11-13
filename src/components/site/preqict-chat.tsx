/**
 * PreQict Chat Interface
 * Intelligent conversational AI assistant for sports betting
 */

import React, { useState, useRef, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { MessageCircle, X, Send, Loader, Sparkles, ExternalLink, Search, Bot, ThumbsUp, ThumbsDown } from "lucide-react";
import { cn } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useIsMobile } from "@/hooks/use-mobile";
import { isAuthenticated } from "@/lib/auth";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  sources?: Array<{ title: string; url: string; source: string }>;
  searchPerformed?: boolean;
  conversationId?: string;
  feedback?: "helpful" | "not_helpful" | null;
};

export function PreQictChat() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isMobile = useIsMobile();
  const [sessionId] = useState(() => `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`);

  // Check if user is authenticated
  const isLoggedIn = isAuthenticated();

  // Don't render chat if not logged in
  if (!isLoggedIn) {
    return null;
  }

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  const handleSendMessage = async () => {
    const message = input.trim();
    if (!message || isLoading) return;

    // Add user message FIRST
    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      role: "user",
      content: message,
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, userMsg]);

    // Clear input and set loading state AFTER adding message
    setInput("");
    setIsLoading(true);

    try {
      // Call Edidangle API with preqict action
      const response = await fetch("/api/edidangle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "preqict",
          message,
          sessionId,
          history: messages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`);
      }

      const result = await response.json();

      // Handle both old and new response formats
      let replyText: string;
      let sources: any[] | undefined;
      let searchPerformed: boolean = false;
      let conversationId: string | undefined;

      if (typeof result === "object" && result !== null) {
        // New format: { status: "ok", reply: "...", sources: [...], searchPerformed: true, conversationId: "..." }
        if (result.status === "ok" || result.status === "error") {
          replyText = result.reply || "No response received";
          sources = result.sources;
          searchPerformed = result.searchPerformed || false;
          conversationId = result.conversationId;
        } else {
          // Fallback for unexpected format
          replyText = JSON.stringify(result);
        }
      } else {
        replyText = String(result);
      }

      const assistantMsg: Message = {
        id: `msg-${Date.now()}-resp`,
        role: "assistant",
        content: replyText,
        timestamp: new Date(),
        sources,
        searchPerformed,
        conversationId,
        feedback: null,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (error) {
      const errorMsg: Message = {
        id: `msg-${Date.now()}-error`,
        role: "assistant",
        content: `Sorry, I ran into an issue: ${error instanceof Error ? error.message : "Unknown error"}`,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFeedback = async (messageId: string, rating: "helpful" | "not_helpful") => {
    const message = messages.find((m) => m.id === messageId);
    if (!message?.conversationId) return;

    // Optimistically update UI
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, feedback: rating } : m
      )
    );

    try {
      await fetch("/api/edidangle", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "preqict_feedback",
          conversationId: message.conversationId,
          rating,
        }),
      });
    } catch (error) {
      console.error("Failed to submit feedback:", error);
      // Revert on error
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, feedback: null } : m
        )
      );
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Reusable Chat Content - wrapped in useMemo to prevent re-creating on every render
  const chatContent = useMemo(() => (
    <>
      {/* Header */}
      <div className="bg-gradient-to-r from-teal-600 to-teal-700 text-white p-4 border-b md:rounded-t-lg shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5" />
            <div>
              <h3 className="font-semibold">PreQict</h3>
              <p className="text-xs text-teal-100">
                Sports research & betting insights
              </p>
            </div>
          </div>
          {!isMobile && (
            <button
              onClick={() => setIsOpen(false)}
              className="p-2 hover:bg-teal-800 rounded-full transition-colors"
              aria-label="Close chat"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
        {messages.length === 0 ? (
          <div className="text-center text-muted-foreground text-sm py-8">
            <Bot className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p className="font-medium">Hey there! 👋</p>
            <p className="text-xs mt-2 opacity-70">
              Ask me about sports, betting trends, upcoming matches, or your
              performance.
            </p>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col gap-2",
                  msg.role === "user" ? "items-end" : "items-start"
                )}
              >
                <div
                  className={cn(
                    "max-w-[85%] px-3 py-2 rounded-lg text-sm",
                    msg.role === "user"
                      ? "bg-teal-600 text-white rounded-br-none"
                      : "bg-muted text-foreground rounded-bl-none"
                  )}
                >
                  {msg.searchPerformed && (
                    <div className="flex items-center gap-1 text-xs opacity-70 mb-1">
                      <Search className="h-3 w-3" />
                      <span>Researched current information</span>
                    </div>
                  )}
                  <div className="whitespace-pre-wrap">
                    {msg.role === "assistant" ? (
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          // Headings
                          h1: ({ node, ...props }) => (
                            <h1 className="text-lg font-bold mt-4 mb-2" {...props} />
                          ),
                          h2: ({ node, ...props }) => (
                            <h2 className="text-base font-bold mt-3 mb-2" {...props} />
                          ),
                          h3: ({ node, ...props }) => (
                            <h3 className="text-sm font-bold mt-2 mb-1" {...props} />
                          ),
                          h4: ({ node, ...props }) => (
                            <h4 className="text-sm font-semibold mt-2 mb-1" {...props} />
                          ),
                          // Paragraphs
                          p: ({ node, ...props }) => (
                            <p className="mb-2 last:mb-0" {...props} />
                          ),
                          // Links
                          a: ({ node, ...props }) => (
                            <a
                              className="text-teal-600 hover:text-teal-700 underline"
                              target="_blank"
                              rel="noopener noreferrer"
                              {...props}
                            />
                          ),
                          // Lists
                          ul: ({ node, ...props }) => (
                            <ul className="list-disc list-inside mb-2 space-y-1" {...props} />
                          ),
                          ol: ({ node, ...props }) => (
                            <ol className="list-decimal list-inside mb-2 space-y-1" {...props} />
                          ),
                          li: ({ node, ...props }) => (
                            <li className="ml-2" {...props} />
                          ),
                          // Blockquotes
                          blockquote: ({ node, ...props }) => (
                            <blockquote
                              className="border-l-4 border-muted pl-3 italic my-2"
                              {...props}
                            />
                          ),
                          // Code
                          code: ({ node, inline, ...props }) =>
                            inline ? (
                              <code
                                className="bg-muted px-1.5 py-0.5 rounded text-xs font-mono"
                                {...props}
                              />
                            ) : (
                              <code
                                className="block bg-muted p-2 rounded text-xs font-mono overflow-x-auto my-2"
                                {...props}
                              />
                            ),
                          // Tables
                          table: ({ node, ...props }) => (
                            <div className="overflow-x-auto my-2">
                              <table
                                className="min-w-full border-collapse border border-border text-xs"
                                {...props}
                              />
                            </div>
                          ),
                          thead: ({ node, ...props }) => (
                            <thead className="bg-muted" {...props} />
                          ),
                          th: ({ node, ...props }) => (
                            <th className="border border-border px-2 py-1 text-left font-semibold" {...props} />
                          ),
                          td: ({ node, ...props }) => (
                            <td className="border border-border px-2 py-1" {...props} />
                          ),
                          // Strong and emphasis
                          strong: ({ node, ...props }) => (
                            <strong className="font-bold" {...props} />
                          ),
                          em: ({ node, ...props }) => (
                            <em className="italic" {...props} />
                          ),
                        }}
                      >
                        {msg.content}
                      </ReactMarkdown>
                    ) : (
                      msg.content
                    )}
                  </div>
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-border/50">
                      <p className="text-xs opacity-70 mb-1">Sources:</p>
                      <div className="space-y-1">
                        {msg.sources.map((source, idx) => (
                          <a
                            key={idx}
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs hover:underline opacity-80 hover:opacity-100"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span className="truncate">
                              {source.title} ({source.source})
                            </span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                {/* Feedback Buttons (only for assistant messages) */}
                {msg.role === "assistant" && msg.conversationId && (
                  <div className="flex items-center gap-2 mt-1">
                    <button
                      onClick={() => handleFeedback(msg.id, "helpful")}
                      disabled={msg.feedback !== null}
                      className={cn(
                        "flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors",
                        msg.feedback === "helpful"
                          ? "bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300"
                          : "hover:bg-muted text-muted-foreground",
                        msg.feedback !== null && msg.feedback !== "helpful" && "opacity-50"
                      )}
                      title="Helpful response"
                    >
                      <ThumbsUp className="h-3 w-3" />
                      {msg.feedback === "helpful" && <span>Helpful</span>}
                    </button>
                    <button
                      onClick={() => handleFeedback(msg.id, "not_helpful")}
                      disabled={msg.feedback !== null}
                      className={cn(
                        "flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors",
                        msg.feedback === "not_helpful"
                          ? "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300"
                          : "hover:bg-muted text-muted-foreground",
                        msg.feedback !== null && msg.feedback !== "not_helpful" && "opacity-50"
                      )}
                      title="Not helpful"
                    >
                      <ThumbsDown className="h-3 w-3" />
                      {msg.feedback === "not_helpful" && <span>Not helpful</span>}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {isLoading && (
              <div className="flex gap-2">
                <div className="bg-muted text-foreground px-3 py-2 rounded-lg text-sm rounded-bl-none flex items-center gap-2">
                  <Loader className="h-4 w-4 animate-spin" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Input */}
      <div className="border-t border-border p-3 bg-muted/50 md:rounded-b-lg shrink-0">
        <div className="flex gap-2">
          <Input
            ref={inputRef}
            placeholder="Ask me anything..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            className="text-base md:text-sm"
            maxLength={1000}
            aria-label="Message input"
            autoComplete="off"
          />
          <Button
            size="sm"
            onClick={handleSendMessage}
            disabled={!input.trim() || isLoading}
            className="bg-teal-600 hover:bg-teal-700 shrink-0"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </>
  ), [messages, isLoading, input, isMobile, handleKeyDown, handleSendMessage, handleFeedback]);

  // Mobile: Drawer (bottom sheet)
  if (isMobile) {
    return (
      <>
        <Drawer open={isOpen} onOpenChange={setIsOpen}>
          <DrawerTrigger asChild>
            <button
              className="fixed bottom-6 right-6 p-4 rounded-full shadow-lg transition-all hover:scale-110 z-40 bg-teal-500 hover:bg-teal-600"
              title="Open PreQict - Sports Intelligence Assistant"
              aria-label="Open chat"
            >
              <Bot className="h-6 w-6 text-white" />
            </button>
          </DrawerTrigger>
          <DrawerContent className="h-[85vh] flex flex-col">
            {chatContent}
          </DrawerContent>
        </Drawer>
      </>
    );
  }

  // Desktop: Card
  return (
    <>
      {/* Floating Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "fixed bottom-6 right-6 p-4 rounded-full shadow-lg transition-all hover:scale-110 z-40",
          isOpen
            ? "bg-red-500 hover:bg-red-600"
            : "bg-teal-500 hover:bg-teal-600"
        )}
        title={isOpen ? "Close PreQict" : "Open PreQict - Sports Intelligence Assistant"}
        aria-label={isOpen ? "Close chat" : "Open chat"}
      >
        {isOpen ? (
          <X className="h-6 w-6 text-white" />
        ) : (
          <Bot className="h-6 w-6 text-white" />
        )}
      </button>

      {/* Chat Window */}
      {isOpen && (
        <Card className="fixed bottom-24 right-6 w-96 max-h-[32rem] shadow-xl z-40 flex flex-col bg-background border border-border rounded-lg">
          {chatContent}
        </Card>
      )}
    </>
  );
}
