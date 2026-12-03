import "./globals.css";

export const metadata = {
  title: "Table & Clay — Crockery Store",
  description: "Dinner sets, tea sets, glassware, cutlery and serveware. Cash on delivery, fragile-safe packing.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
