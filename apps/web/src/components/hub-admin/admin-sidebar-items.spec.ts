import * as fs from "fs";
import * as path from "path";

import { adminSidebarItems, readyAdminNav } from "./admin-sidebar-items";

describe("[AD:S2-8] sidebar khu admin", () => {
  const app = path.join(__dirname, "../../app/(admin)/(hub-admin)");

  it("S2 chỉ hiện Nhật ký admin; nhóm rỗng bị bỏ", () => {
    expect(readyAdminNav().map((g) => [g.id, g.items.map((i) => i.id)])).toEqual([["system", ["audit"]]]);
  });

  it("mục bật `ready` khi và chỉ khi trang của nó tồn tại (không link chết, không trang mồ côi)", () => {
    for (const item of adminSidebarItems.flatMap((g) => g.items)) {
      // `/admin` hiện chỉ chuyển hướng sang nhật ký (Tổng quan là S7) nên không tính là trang đã ship.
      if (item.url === "/admin") continue;
      expect({ id: item.id, page: fs.existsSync(path.join(app, item.url, "page.tsx")) }).toEqual({ id: item.id, page: item.ready });
    }
  });
});
