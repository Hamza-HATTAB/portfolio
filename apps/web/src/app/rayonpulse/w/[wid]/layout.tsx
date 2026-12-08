import { WorkspaceFrame } from "@/components/workbench/workspace-frame"

export default function WorkspaceLayout(props: LayoutProps<"/rayonpulse/w/[wid]">) {
  return <WorkspaceFrame product="rayonpulse" {...props} />
}
