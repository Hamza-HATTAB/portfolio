import { WorkspaceFrame } from "@/components/workbench/workspace-frame"

export default function WorkspaceLayout(props: LayoutProps<"/georadar/w/[wid]">) {
  return <WorkspaceFrame product="georadar" {...props} />
}
