import * as fs from "fs";
import * as path from "path";

import { adminGateState } from "./admin-gate";

describe("[AD:S2-7] AdminGuard (khu admin)", () => {
  it("chỉ admin mới được render trang con; đang kiểm phiên hoặc không phải admin thì không", () => {
    expect(adminGateState(true, null)).toBe("wait");
    expect(adminGateState(true, { user: { isOperator: true } })).toBe("wait");
    expect(adminGateState(false, null)).toBe("wait");
    expect(adminGateState(false, { user: { isOperator: false } })).toBe("deny");
    expect(adminGateState(false, { user: {} })).toBe("deny");
    expect(adminGateState(false, { user: { isOperator: true } })).toBe("allow");
  });

  it("component dùng đúng hàm này và layout bọc CẢ khung admin trong guard (sidebar/trang con nằm bên trong)", () => {
    const guard = fs.readFileSync(path.join(__dirname, "admin-guard.tsx"), "utf8");
    expect(guard).toContain("adminGateState(");
    expect(guard).toMatch(/state === "allow"\s*\)\s*return <>\{children\}<\/>/);
    const layout = fs.readFileSync(path.join(__dirname, "../../app/(admin)/(hub-admin)/admin/layout.tsx"), "utf8");
    expect(layout.indexOf("<AdminGuard>")).toBeGreaterThan(layout.indexOf("<AuthGuard"));
    expect(layout.indexOf("{children}")).toBeGreaterThan(layout.indexOf("<AdminGuard>"));
    expect(layout.indexOf("<AdminSidebar")).toBeGreaterThan(layout.indexOf("<AdminGuard>"));
  });

  it("khu admin không nối socket dự án (tránh ghi project.view oan); header không kéo chuông/badge/banner", () => {
    const layout = fs.readFileSync(path.join(__dirname, "../../app/(admin)/(hub-admin)/admin/layout.tsx"), "utf8");
    expect(layout).toContain("<AuthGuard realtime={false}>");
    for (const file of ["admin-header.tsx", "../../app/(admin)/(hub-admin)/admin/layout.tsx"]) {
      expect(fs.readFileSync(path.join(__dirname, file), "utf8")).not.toMatch(/import .*(AlertBell|RealtimeBadge|AlertBanner|AlertNotifier|StorageBanner)/);
    }
  });
});
