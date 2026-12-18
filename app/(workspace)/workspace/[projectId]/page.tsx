import { Suspense } from "react";
import { AgentChat } from "@/components/workspace/AgentChat";
import { CodeReviewPanel } from "@/components/workspace/CodeReviewPanel";
import { PresenceBar } from "@/components/workspace/PresenceBar";
import { ProjectBoard } from "@/components/workspace/ProjectBoard";
import { WorkspacePanels } from "@/components/workspace/WorkspacePanels";
import { getProject } from "@/lib/projects";
import type { Metadata } from "next";
import Link from "next/link";

export function generateStaticParams() {
  return [{ projectId: "demo" }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectId: string }>;
}): Promise<Metadata> {
  const { projectId } = await params;
  return { title: getProject(projectId).name };
}

export default function WorkspacePage({ params }: { params: Promise<{ projectId: string }> }) {
  return (
    <Suspense fallback={<WorkspaceFallback />}>
      <WorkspaceContent params={params} />
    </Suspense>
  );
}

async function WorkspaceContent({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = getProject(projectId);

  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link href="/" className="text-sm font-medium tracking-tight">
            zelezo
          </Link>
          <h1 className="truncate font-display text-2xl leading-tight">{project.name}</h1>
          <p className="truncate text-sm text-muted">
            {project.client} · {project.summary}
          </p>
        </div>
        <PresenceBar members={project.members} />
      </header>
      <WorkspacePanels
        plan={<ProjectBoard initialCards={project.cards} />}
        chat={<AgentChat projectName={project.name} />}
        review={<CodeReviewPanel filePath={project.filePath} diff={project.diff} notes={project.notes} />}
      />
    </div>
  );
}

function WorkspaceFallback() {
  return (
    <div className="flex h-dvh flex-col bg-background">
      <header className="border-b border-line px-4 py-3">
        <p className="text-sm font-medium">zelezo</p>
        <p className="mt-2 text-sm text-muted">Opening the room…</p>
      </header>
    </div>
  );
}
