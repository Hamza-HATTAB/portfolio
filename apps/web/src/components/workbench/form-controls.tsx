import { ChevronDown } from "lucide-react"
import type { ComponentProps, ReactNode } from "react"

export function Select(props: ComponentProps<"select">) {
  return <span className="select-control">
    <select {...props} />
    <ChevronDown className="select-chevron" size={17} aria-hidden />
  </span>
}

export function Summary({ children }: { children: ReactNode }) {
  return <summary className="disclosure-summary">
    <ChevronDown size={17} aria-hidden />
    {children}
  </summary>
}
