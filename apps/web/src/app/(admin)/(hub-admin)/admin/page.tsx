import { redirect } from "next/navigation";

/** Tổng quan thật là story S7 (SPEC-admin-console §5.1); tạm thời `/admin` mở Nhật ký admin. */
export default function AdminHomePage() {
  redirect("/admin/audit");
}
