import { defineMessages } from "../locales";

/**
 * Trang giới thiệu công khai `/about`. Mọi khẳng định bám docs/ARCHITECTURE.md + docs/EVENT-CATALOG.md + code —
 * không số đo, không khách hàng. Mã/JSON/tên header nằm thẳng trong component (không dịch).
 */
export const about = defineMessages("about", {
  vi: {
    "about.meta.title": "Giới thiệu — Webhook Hub",
    "about.meta.description":
      "Webhook Hub nhận webhook từ nhiều nền tảng, xác thực, lưu bền, chuẩn hoá về kiểu chuẩn và chuyển tiếp tới ứng dụng của bạn.",
    "about.nav.login": "Đăng nhập",
    "about.nav.register": "Đăng ký",
    "about.nav.theme": "Giao diện: {mode}. Bấm để đổi",
    "about.nav.lang": "Chuyển sang tiếng Anh",
    "about.nav.skip": "Tới nội dung",

    "about.hero.title": "Webhook vào nhiều kiểu,",
    "about.hero.title.accent": "ra một kiểu.",
    "about.hero.lead":
      "Webhook Hub là trạm trung chuyển đứng giữa các nền tảng và ứng dụng của bạn: nhận, xác thực, lưu lại, chuẩn hoá rồi giao tới đích.",
    "about.hero.cta": "Tạo tài khoản",
    "about.hero.quickstart": "Đọc hướng dẫn bắt đầu",

    "about.pipe.label": "Đường đi của một webhook qua hub",
    "about.pipe.sources": "Nguồn gửi tới",
    "about.pipe.sources.note": "PayOS, SePay, GitHub, Stripe hoặc nguồn tự cấu hình",
    "about.pipe.verify": "Xác thực",
    "about.pipe.verify.note": "Sai chữ ký hay khoá thì bị từ chối ngay",
    "about.pipe.commit": "Lưu bền",
    "about.pipe.commit.note": "Ghi xong vào PostgreSQL rồi mới trả 2xx",
    "about.pipe.normalize": "Chuẩn hoá",
    "about.pipe.normalize.note": "Đổi về kiểu chuẩn khi có ánh xạ, rồi chọn đích",
    "about.pipe.deliver": "Giao đi",
    "about.pipe.deliver.note": "Webhook được ký, lỗi tạm thì gửi lại",
    "about.pipe.pause": "Dừng chuyển động",
    "about.pipe.play": "Chạy tiếp",

    "about.why.title": "Mỗi nền tảng nói một kiểu",
    "about.why.body":
      "Cách ký, hình dạng dữ liệu và cách gửi lại đều khác nhau. Nối thẳng từng cái vào ứng dụng thì mã lặp, mất tin khi đích sập và khó tra lại chuyện đã xảy ra. Hub gom phần đó về một chỗ.",
    "about.why.table": "Cách hub xác thực từng nguồn",
    "about.why.col.source": "Nguồn",
    "about.why.col.how": "Cách kiểm",
    "about.why.payos": "Checksum HMAC-SHA256 trên phần dữ liệu đã sắp khoá",
    "about.why.sepay": "Khoá API dùng chung trong header, không ký nội dung",
    "about.why.github": "HMAC-SHA256 trên nguyên văn body",
    "about.why.stripe": "Header `Stripe-Signature`, kiểm bằng SDK trên body gốc",
    "about.why.custom": "Nguồn tự cấu hình",
    "about.why.custom.how":
      "HMAC (SHA-1, SHA-256, SHA-512) trên body hoặc chuỗi ghép theo mẫu, token cố định ở header, Basic hoặc query, hay Standard Webhooks",
    "about.why.footnote":
      "Chữ ký và khoá luôn được so theo thời gian không đổi. Có thêm loại nguồn không xác thực cho bên không ký được; tin từ đó được đánh dấu `verified: false`.",

    "about.ack.title": "Chưa lưu xong thì chưa gật đầu",
    "about.ack.body":
      "Trả lời thành công nghĩa là bên gửi sẽ không gửi lại nữa. Vì vậy thứ tự dưới đây là cố định, và hub không gọi dịch vụ ngoài nào trong lúc nhận.",
    "about.ack.verify": "Kiểm chữ ký trên đúng các byte nhận được",
    "about.ack.lookup": "Hỏi nhanh Redis xem khoá này đã gặp chưa",
    "about.ack.insert": "Mở giao dịch, ghi bản thô cùng một dòng outbox",
    "about.ack.commit": "Từ đây tin đã an toàn trên đĩa",
    "about.ack.cache": "Ghi khoá vào Redis, lỗi ở bước này thì bỏ qua",
    "about.ack.reply": "Trả 2xx đúng định dạng bên gửi mong đợi",
    "about.ack.fail": "Ghi hỏng vì lý do khác thì trả 5xx, để bên gửi gửi lại.",

    "about.dup.title": "Gửi hai lần, xử lý một lần",
    "about.dup.body":
      "Bên gửi được phép gửi lại. Ràng buộc duy nhất trong PostgreSQL là trọng tài; Redis chỉ là đường tắt và được phép sai.",
    "about.dup.sample": "Minh hoạ chạy ngay trong trình duyệt, không gọi máy chủ.",
    "about.dup.send": "Gửi cùng một webhook",
    "about.dup.reset": "Làm lại",
    "about.dup.redis": "Xoá dữ liệu Redis",
    "about.dup.empty": "Chưa gửi lần nào.",
    "about.dup.first": "Lần {n}: khoá mới, đã ghi và COMMIT, trả 2xx",
    "about.dup.cache": "Lần {n}: Redis đã có khoá, trả lời là bản trùng, không mở giao dịch ghi và không thêm sự kiện",
    "about.dup.db": "Lần {n}: PostgreSQL từ chối khoá đã có, huỷ giao dịch, không thêm sự kiện, trả lời là bản trùng",
    "about.dup.count": "Sự kiện đã lưu",
    "about.dup.redis.has": "có khoá",
    "about.dup.redis.empty": "trống",

    "about.shape.title": "Cùng một việc, cùng một hình dạng",
    "about.shape.body":
      "Tiền vào từ SePay, PayOS hay Stripe đều ra `payment.received`, và trường của riêng từng bên còn nguyên trong `data.raw`. Ngoài ra có `payment.sent`, `payment.failed`, `payment.refunded` và các kiểu repo. Loại chưa có ánh xạ giữ tên gốc, mang `normalized: false`, body nằm trong `data.raw`.",
    "about.shape.pick": "Chọn nguồn gửi",
    "about.shape.in": "Bên gửi đưa vào",
    "about.shape.out": "Hub giao ra",
    "about.shape.note": "Dữ liệu mẫu, rút gọn.",

    "about.retry.title": "Đích sập thì hàng chờ giữ hộ",
    "about.retry.body":
      "Lỗi tạm thời (5xx, 408, 429, quá giờ, mất mạng) được gửi lại theo năm bậc giãn dần, tổng cộng sáu lần. Lỗi 4xx khác là sai cấu hình nên dừng ngay.",
    "about.retry.first": "gửi ngay",
    "about.retry.wait": "chờ",
    "about.retry.seconds": "{n} giây",
    "about.retry.minutes": "{n} phút",
    "about.retry.hours": "{n} giờ",
    "about.retry.attempt": "Lần {n}",
    "about.retry.dlq": "Hàng chết",
    "about.retry.dead": "Hết lượt thì vào hàng chết: vẫn nằm trong cơ sở dữ liệu, xem được và phát lại được.",
    "about.retry.circuit":
      "Đích lỗi liên tiếp thì cầu dao mở, hub tạm ngừng đập vào nó rồi thử thăm dò một yêu cầu trước khi mở lại.",

    "about.out.title": "Nhận theo cách hợp với bạn",
    "about.out.push": "Hub đẩy tới",
    "about.out.push.body":
      "Mỗi lượt gửi webhook được ký theo Standard Webhooks. Đích webhook phải trả lời đúng câu thử trước khi nhận tin thật. Ngoài webhook còn có đích Discord và Telegram.",
    "about.out.poll": "Bạn tự kéo về",
    "about.out.poll.body":
      "Không mở được cổng cho bên ngoài thì hỏi hub bằng con trỏ, có thể chờ tối đa 20 giây khi chưa có gì mới.",

    "about.arch.title": "Nhận và xử lý là hai tiến trình",
    "about.arch.body":
      "Phần nhận phải trả lời nhanh, phần xử lý được phép chậm và tăng thêm máy. Mỗi kho dữ liệu có một việc.",
    "about.arch.api": "Nhận webhook, phục vụ API và bảng điều khiển",
    "about.arch.worker": "Chuẩn hoá, định tuyến, giao đi và gửi lại",
    "about.arch.pg": "Nguồn sự thật: bản thô, chống trùng, lịch sử giao",
    "about.arch.mq": "Hàng đợi giữa hai bước và các bậc chờ gửi lại",
    "about.arch.redis": "Đường tắt, cầu dao và giới hạn tốc độ; mất dữ liệu thì chậm đi chứ không sai",

    "about.end.title": "Cắm thử một nguồn đầu tiên",
    "about.end.body": "Đây là đồ án tốt nghiệp, mã nguồn và tài liệu công khai.",
    "about.end.docs": "Tài liệu",
    "about.end.doc.quickstart": "Bắt đầu nhanh",
    "about.end.doc.arch": "Kiến trúc",
    "about.end.doc.catalog": "Danh mục kiểu chuẩn",
    "about.end.privacy": "Chính sách quyền riêng tư",
  },
  en: {
    "about.meta.title": "About — Webhook Hub",
    "about.meta.description":
      "Webhook Hub receives webhooks from many platforms, verifies them, stores them durably, normalizes them to standard types and forwards them to your app.",
    "about.nav.login": "Sign in",
    "about.nav.register": "Sign up",
    "about.nav.theme": "Theme: {mode}. Click to change",
    "about.nav.lang": "Switch to Vietnamese",
    "about.nav.skip": "Skip to content",

    "about.hero.title": "Many webhook dialects in,",
    "about.hero.title.accent": "one shape out.",
    "about.hero.lead":
      "Webhook Hub sits between platforms and your app: it receives, verifies, stores, normalizes and then delivers.",
    "about.hero.cta": "Create an account",
    "about.hero.quickstart": "Read the quickstart",

    "about.pipe.label": "The path of one webhook through the hub",
    "about.pipe.sources": "Sources send",
    "about.pipe.sources.note": "PayOS, SePay, GitHub, Stripe or a custom source",
    "about.pipe.verify": "Verify",
    "about.pipe.verify.note": "A bad signature or key is rejected at once",
    "about.pipe.commit": "Persist",
    "about.pipe.commit.note": "Written to PostgreSQL before any 2xx",
    "about.pipe.normalize": "Normalize",
    "about.pipe.normalize.note": "Reshaped to a standard type when one is mapped, then routed",
    "about.pipe.deliver": "Deliver",
    "about.pipe.deliver.note": "Webhooks are signed; temporary failures are retried",
    "about.pipe.pause": "Pause motion",
    "about.pipe.play": "Resume motion",

    "about.why.title": "Every platform speaks its own dialect",
    "about.why.body":
      "Signing, data shape and redelivery all differ. Wiring each one straight into your app means repeated code, lost messages when the receiver is down and no easy way to look back. The hub keeps that in one place.",
    "about.why.table": "How the hub authenticates each source",
    "about.why.col.source": "Source",
    "about.why.col.how": "Check",
    "about.why.payos": "HMAC-SHA256 checksum over the key-sorted data object",
    "about.why.sepay": "Shared API key in a header; the content is not signed",
    "about.why.github": "HMAC-SHA256 over the raw body",
    "about.why.stripe": "`Stripe-Signature` header, checked by the SDK on the raw body",
    "about.why.custom": "Custom source",
    "about.why.custom.how":
      "HMAC (SHA-1, SHA-256, SHA-512) over the body or a templated string, a static token in a header, Basic auth or query, or Standard Webhooks",
    "about.why.footnote":
      "Signatures and keys are always compared in constant time. There is also an unverified source type for senders that cannot sign; its messages are marked `verified: false`.",

    "about.ack.title": "No acknowledgement before it is saved",
    "about.ack.body":
      "A successful reply means the sender will not send again. So this sequence is fixed, and the hub calls no outside service while receiving.",
    "about.ack.verify": "Check the signature on the exact bytes received",
    "about.ack.lookup": "Ask Redis quickly whether this key was seen",
    "about.ack.insert": "Open a transaction, write the raw request and an outbox row",
    "about.ack.commit": "From here the message is safe on disk",
    "about.ack.cache": "Write the key to Redis; a failure here is ignored",
    "about.ack.reply": "Reply 2xx in the format the sender expects",
    "about.ack.fail": "If the write fails for another reason, the hub replies 5xx so the sender tries again.",

    "about.dup.title": "Sent twice, handled once",
    "about.dup.body":
      "Senders are allowed to send again. A unique constraint in PostgreSQL is the referee; Redis is only a shortcut and may be wrong.",
    "about.dup.sample": "An illustration running in your browser. It calls no server.",
    "about.dup.send": "Send the same webhook",
    "about.dup.reset": "Start over",
    "about.dup.redis": "Wipe Redis",
    "about.dup.empty": "Nothing sent yet.",
    "about.dup.first": "Attempt {n}: new key, written and committed, reply 2xx",
    "about.dup.cache": "Attempt {n}: Redis has the key, reply duplicate, no write transaction and no new event row",
    "about.dup.db":
      "Attempt {n}: PostgreSQL rejects the existing key and rolls back, no new event row, reply duplicate",
    "about.dup.count": "Events stored",
    "about.dup.redis.has": "has the key",
    "about.dup.redis.empty": "empty",

    "about.shape.title": "Same event, same shape",
    "about.shape.body":
      "Money arriving through SePay, PayOS or Stripe comes out as `payment.received`, with each sender's own fields kept in `data.raw`. There are also `payment.sent`, `payment.failed`, `payment.refunded` and repo types. Anything not mapped keeps its original name, carries `normalized: false` and puts the body in `data.raw`.",
    "about.shape.pick": "Choose a sender",
    "about.shape.in": "What the sender posts",
    "about.shape.out": "What the hub delivers",
    "about.shape.note": "Sample data, trimmed.",

    "about.retry.title": "When the receiver is down, the queue holds on",
    "about.retry.body":
      "Temporary failures (5xx, 408, 429, timeout, network) are retried on five widening tiers, six attempts in total. Other 4xx answers are configuration mistakes, so they stop at once.",
    "about.retry.first": "sent at once",
    "about.retry.wait": "wait",
    "about.retry.seconds": "{n} s",
    "about.retry.minutes": "{n} min",
    "about.retry.hours": "{n} h",
    "about.retry.attempt": "Attempt {n}",
    "about.retry.dlq": "Dead letter",
    "about.retry.dead":
      "After the last tier it goes to the dead-letter list: kept in the database, inspectable and replayable.",
    "about.retry.circuit":
      "After repeated failures the circuit opens: the hub stops hitting that receiver, then probes with one request before closing again.",

    "about.out.title": "Receive whichever way suits you",
    "about.out.push": "The hub pushes",
    "about.out.push.body":
      "Each webhook send is signed with Standard Webhooks. A webhook receiver must answer a challenge before it gets real traffic. Discord and Telegram destinations exist too.",
    "about.out.poll": "You pull",
    "about.out.poll.body":
      "If you cannot open a port to the outside, ask the hub with a cursor, waiting up to 20 seconds when nothing is new.",

    "about.arch.title": "Receiving and processing are two processes",
    "about.arch.body":
      "Receiving must answer fast; processing may be slow and can add machines. Each store has one job.",
    "about.arch.api": "Receives webhooks, serves the API and the console",
    "about.arch.worker": "Normalizes, routes, delivers and retries",
    "about.arch.pg": "Source of truth: raw requests, deduplication, delivery history",
    "about.arch.mq": "Queues between the two steps and the retry tiers",
    "about.arch.redis": "Shortcut, circuit breaker and rate limits; losing it makes things slower, not wrong",

    "about.end.title": "Plug in your first source",
    "about.end.body": "This is a graduation project; code and documents are public.",
    "about.end.docs": "Documents",
    "about.end.doc.quickstart": "Quickstart",
    "about.end.doc.arch": "Architecture",
    "about.end.doc.catalog": "Standard type catalog",
    "about.end.privacy": "Privacy policy",
  },
});
