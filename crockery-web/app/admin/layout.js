import "./admin.css";

export const metadata = {
  title: "Admin · Irfan Crockery",
  robots: { index: false, follow: false },
};

// Every /admin page renders inside .adm, which scopes the admin design
// system (admin.css) so it never leaks into the storefront.
export default function AdminLayout({ children }) {
  return <div className="adm">{children}</div>;
}
