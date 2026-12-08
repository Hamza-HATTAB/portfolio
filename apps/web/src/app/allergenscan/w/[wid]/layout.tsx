import { WorkspaceFrame } from "@/components/workbench/workspace-frame"

export default function WorkspaceLayout(props: LayoutProps<"/allergenscan/w/[wid]">) {
  return <WorkspaceFrame product="allergenscan" {...props} />
}
