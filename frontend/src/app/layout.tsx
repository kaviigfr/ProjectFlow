import type { Metadata } from "next";
import "./globals.css";
import { ThemeSync } from "@/components/appearance-setting";
import { themeScript } from "@/lib/theme";

export const metadata: Metadata = {
  title: "ProjectFlow",
  description: "A clearer place for projects, people, and progress.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en" className="h-full antialiased" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body className="min-h-full"><ThemeSync />{children}</body></html>;
}
