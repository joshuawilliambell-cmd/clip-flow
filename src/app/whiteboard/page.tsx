import type { Metadata } from "next";
import Link from "next/link";
import { WhiteboardCovers } from "@/components/WhiteboardCovers";

export const metadata: Metadata = {
  title: "Whiteboard covers · Love's Enterprise Studio",
  description:
    "Upload a photo holding a blank whiteboard and add personalized marker writing for each customer.",
};

export default function WhiteboardPage() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--ink)] bg-[var(--yellow)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 md:px-6">
          <h1 className="font-hero text-[1.6rem] leading-none md:text-[2rem]">
            Whiteboard covers
          </h1>
          <Link
            href="/"
            className="rounded-[var(--radius-md)] border border-[var(--ink)] bg-white px-3 py-1.5 text-sm font-semibold"
          >
            ← Back to Enterprise Studio
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5 md:px-6 md:py-7">
        <section className="studio-panel p-4 md:p-7">
          <WhiteboardCovers />
        </section>
      </main>
    </div>
  );
}
