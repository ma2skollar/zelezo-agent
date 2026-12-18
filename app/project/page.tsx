import type { Metadata } from "next";
import { ProjectRoom } from "@/components/project/ProjectRoom";

export const metadata: Metadata = {
  title: "Hausverwaltung Lindenhof",
  description: "The email module for Hausverwaltung Lindenhof, with the team and their agents in one room.",
};

export default function ProjectPage() {
  return <ProjectRoom />;
}
