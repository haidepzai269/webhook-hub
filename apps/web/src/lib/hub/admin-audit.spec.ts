import { createT, DICTIONARIES, LOCALES } from "../i18n/dictionary";
import { ADMIN_ACTIONS, adminActionKey, adminActionTone, adminAuditQuery } from "./admin-audit";
import { ADMIN_AUDIT_PARAMS, readParams } from "./list-url";

describe("[AD:S2-9] trang Nhật ký admin (phần thuần)", () => {
  it("mặc định ẩn lượt vào dự án; bật `views=1` thì không gửi hideViews; `views` không gửi lên API", () => {
    expect(adminAuditQuery({})).toBe("hideViews=1");
    expect(adminAuditQuery({ views: "1" })).toBe("");
    expect(adminAuditQuery({ actor: "a@b.vn", action: "account.lock", before: "abcdefgh" })).toBe(
      "action=account.lock&actor=a%40b.vn&before=abcdefgh&hideViews=1",
    );
  });

  it("URL chỉ nhận giá trị hợp lệ", () => {
    const p = new URLSearchParams("action=x'--&views=2&target=%25&from=hom-qua&actor=me");
    expect(readParams(p, ADMIN_AUDIT_PARAMS)).toEqual({ target: "%", actor: "me" });
  });

  it("mỗi hành động của tập đóng có nhãn vi + en; hành động lạ không có nhãn", () => {
    for (const a of ADMIN_ACTIONS) {
      const key = adminActionKey(a)!;
      for (const locale of LOCALES) expect(DICTIONARIES[locale][key]).toBeTruthy();
      expect(createT("vi")(key)).not.toBe(a);
    }
    expect(adminActionKey("project.write")).toBe("hubadmin.audit.action.project.write");
    expect(adminActionKey("account.delete")).toBeNull();
    expect(adminActionTone("account.lock")).toBe("bad");
    expect(adminActionTone("account.unlock")).toBe("ok");
    expect(adminActionTone("project.view")).toBe("idle");
  });
});
