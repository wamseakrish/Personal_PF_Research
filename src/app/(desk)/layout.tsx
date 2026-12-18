import { DeskProvider } from "@/components/DeskProvider";

export default function DeskLayout({ children }: { children: React.ReactNode }) {
  return <DeskProvider>{children}</DeskProvider>;
}
