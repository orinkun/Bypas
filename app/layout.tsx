import "./globals.css";

export const metadata = {
  title: "Universal Bypass",
  description: "Resolve ad-links securely",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script src="https://cdn.tailwindcss.com"></script>
      </head>
      <body className="bg-zinc-950 text-white antialiased">{children}</body>
    </html>
  );
}
