import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Self-hosted (OFL, see ./fonts/OFL-*.txt) so builds never need network access.
const karla = localFont({
  src: "./fonts/Karla-latin-variable.woff2",
  weight: "200 800",
  variable: "--font-karla",
});
const marcellus = localFont({
  src: "./fonts/Marcellus-latin-400.woff2",
  weight: "400",
  variable: "--font-marcellus",
});
const amiri = localFont({
  src: [
    { path: "./fonts/Amiri-arabic-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Amiri-arabic-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-amiri",
});

export const metadata: Metadata = {
  title: "Tarbiyah — Islamic Center Management",
  description:
    "Administration platform for Islamic teaching centers: enrolment, attendance, fees, progress, events and prayer times.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body
        className={`${karla.variable} ${marcellus.variable} ${amiri.variable} font-sans min-h-full flex flex-col`}
      >
        {children}
      </body>
    </html>
  );
}
