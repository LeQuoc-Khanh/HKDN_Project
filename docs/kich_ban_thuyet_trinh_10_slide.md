# Kịch Bản Thuyết Trình & Demo Live — Trọn Bộ 10 Slide (4 Pipeline)

- **Dự án:** AI-Powered API Testing Platform — **Generate · Validate · Execute · Maintain** (Challenge #1: `MiniShop API Lab V1`)
- **Link Slide Canva (4 Pipeline):** https://www.canva.com/d/WZxTUX-iEXDZeaS
- **Nhóm 5 thành viên:**
  - **TV 1 (Lead / Architect):** Lê Quốc Khánh
  - **TV 2 (Backend & Validator):** Đặng Ái Nhân
  - **TV 3 (AI Engineer):** Trương Văn Thiện
  - **TV 4 (Test Runner Engine):** Phạm Quốc Huy
  - **TV 5 (Frontend UI/UX):** Lê Đình Chinh

---

## 1. Bảng Phân Bổ Thời Gian (30 Phút)

| Khung giờ | Thời lượng | Slide / Hoạt động | Người trình bày |
|---|---|---|---|
| `00:00 – 03:00` | 3 phút | Slide 1 & Slide 2 | Lê Quốc Khánh (TV 1) |
| `03:00 – 05:00` | 2 phút | Slide 3 (`01 · GENERATE` P1) | Đặng Ái Nhân (TV 2) |
| `05:00 – 07:30` | 2.5 phút | Slide 4 (`01 · GENERATE` P2) | Trương Văn Thiện (TV 3) |
| `07:30 – 10:00` | 2.5 phút | Slide 5 (`02 · VALIDATE`) | Đặng Ái Nhân + Trương Văn Thiện |
| `10:00 – 14:00` | 4 phút | Slide 6 & Slide 7 (`03 · EXECUTE`) | Phạm Quốc Huy (TV 4) |
| `14:00 – 19:00` | 5 phút | Slide 8 (`04 · MAINTAIN`), Slide 9 & Slide 10 | Lê Quốc Khánh (TV 1) |
| `19:00 – 27:00` | 8 phút | **DEMO LIVE TRÊN TRÌNH DUYỆT** (`http://localhost:5173/`) | Lê Đình Chinh (TV 5) điều khiển chính |
| `27:00 – 30:00` | 3 phút | Chốt bài & Q&A nhanh | Cả nhóm |

---

## 2. Lời Đọc Chi Tiết Từng Slide (Slide 1 → Slide 10)

### SLIDE 1 — Trang Bìa *(~1 phút · TV 1 — Lê Quốc Khánh)*
> "Em xin chào thầy/cô và anh mentor ạ.
>
> Hôm nay nhóm em — gồm 5 thành viên: **Lê Quốc Khánh** (Lead & Architect), **Đặng Ái Nhân** (Backend & Validator), **Trương Văn Thiện** (AI Engineer), **Phạm Quốc Huy** (Test Runner Engine) và **Lê Đình Chinh** (Frontend UI/UX) — xin trình bày sản phẩm **AI-Powered API Testing Platform** cho Challenge #1, kiểm thử trực tiếp trên **MiniShop API Lab V1**.
>
> Sản phẩm là một Web App chạy hoàn toàn trên trình duyệt, vận hành theo **4 pipeline khép kín: Generate – Validate – Execute – Maintain**."

---

### SLIDE 2 — Tổng Quan Demo 4 Pipeline *(~2 phút · TV 1 — Lê Quốc Khánh)*
> "Sau góp ý của anh mentor ở đầu tuần, tụi em xác định rất rõ: mục tiêu của dự án **không phải** là đưa Swagger cho AI viết ra script Python hay JavaScript tự do rồi chạy thử — vì cách đó rất dễ bị AI ảo giác, hay hardcode dữ liệu mẫu dẫn đến lỗi `409` khi chạy lại hoặc `404` khi sang Backend V2, và cực kỳ khó bảo trì.
>
> Thay vào đó, tụi em tách biệt hoàn toàn **dữ liệu test** khỏi **bộ thực thi** và chia thành **4 pipeline** tương ứng với đúng 4 thao tác khi demo trên Web App:
> - **01 · GENERATE:** Parse OpenAPI 3.1 thành ngữ cảnh sạch rồi ép AI sinh **DeclarativeTestSpec dạng JSON** cố định.
> - **02 · VALIDATE:** Đưa toàn bộ test qua **Static Validation Gate 7 bước bằng code thuần** và vòng lặp **Auto-Heal** để chặn ảo giác trước khi chạy.
> - **03 · EXECUTE:** Tự tạo dữ liệu mồi theo chuỗi động, chạy live trên Backend V1, chấm điểm 3 tầng và chạy **Teardown** dọn dẹp.
> - **04 · MAINTAIN:** Nhúng sẵn `SHA-256 rule_hash` và `stable_key` để bước sang Part 02 dễ dàng Diff V1 → V2, khóa dự báo W6 và chạy hồi quy trên V2.
>
> Sau đây tụi em xin đi lần lượt từng pipeline như đang chạy demo thực tế để phân tích cách hệ thống và AI hoạt động bên dưới."

---

### SLIDE 3 — `01 · GENERATE (Phần 1)`: Nạp OpenAPI 3.1 & Ngữ Cảnh Sạch Cho AI *(~2 phút · TV 2 — Đặng Ái Nhân)*
> "Bắt đầu ở **Pipeline 01 · GENERATE**, trên màn hình **API Explorer**, tụi em không ném thẳng cả file Swagger thô cho AI đọc mù quáng, mà xử lý qua 4 bước chuẩn hóa:
> 1. **Nạp & Import:** Người dùng dán URL `https://minishop.ivshcm.com/openapi.json` hoặc upload file JSON/YAML offline, rồi bấm **Import & Parse**.
> 2. **Giải mã cấu trúc:** Vì MiniShop V1 dùng **OpenAPI 3.1**, parser của tụi em giải mã đệ quy toàn bộ `$ref`, xử lý `anyOf` cho các trường nullable, rồi bóc tách sạch `params_schema`, `body_schema`, `rules` và `response_schemas`.
> 3. **Đóng gói bản đồ liên-endpoint:** Thay vì gửi riêng lẻ từng API, hệ thống gửi kèm bản đồ toàn bộ **10 endpoints và `body_schema` phụ trợ** để AI hiểu mối quan hệ giữa *Products → Customers → Carts → Orders*.
> 4. **Gắn dấu vân tay:** Mỗi endpoint được tính ngay mã băm **`SHA-256 rule_hash`** để phát hiện thay đổi schema về sau.
>
> Kết quả ở bước này là hệ thống parse đầy đủ **10/10 endpoints** của MiniShop V1 làm đầu vào sạch cho AI."

---

### SLIDE 4 — `01 · GENERATE (Phần 2)`: Bên Trong Bộ Não Hybrid AI *(~2.5 phút · TV 3 — Trương Văn Thiện)*
> "Khi người dùng bấm **Sinh AI Test**, bên trong bộ não **Hybrid AI** hoạt động như sau:
>
> Trước hết, tụi em sử dụng **Gemini Structured Outputs** kết hợp **Pydantic DTO** để ép AI chỉ được trả về cấu trúc JSON `DeclarativeTestSpec` cố định — tuyệt đối không sinh code tự do. Với mỗi endpoint, AI tự sinh đủ 3 nhóm: **Positive** (luồng hợp lệ), **Boundary** (giá trị biên theo kỹ thuật 3-value bounds) và **Negative** (các ca lỗi `422`, `404`, `409`), đồng thời gắn mã SRS `FR-01` đến `FR-10` và viết tiêu đề tiếng Việt có dấu đầy đủ.
>
> Về tốc độ và độ ổn định khi chạy thực tế: ban đầu gọi tuần tự 10 endpoints mất khá lâu và hay bị cộng dồn test trùng khi bấm lại. Tụi em đã tối ưu bằng cách chạy **song song 4 luồng** (`ThreadPoolExecutor`) kết hợp `thinking_budget=256` nên cả **10 endpoints (~36 test cases)** chỉ mất **khoảng 10.1 giây**; bật cơ chế `replace_existing=True` để tự động thay thế không bị trùng; và thiết kế **failover tự động** từ `gemini-3.5-flash` sang `gemini-3.5-flash-lite` rồi tới *Rule-based fallback* nếu chạm trần quota Free Tier trong ngày."

---

### SLIDE 5 — `02 · VALIDATE`: Static Validation Gate 7 Bước & Vòng Lặp Auto-Heal *(~2.5 phút · TV 2 + TV 3)*
> "Sinh test xong chưa phải là đem chạy ngay — mọi test case đều phải đi qua **Pipeline 02 · VALIDATE** trên màn hình **AI Test Case Studio**, gồm 2 lớp bảo vệ:
>
> **Lớp thứ nhất là Static Validation Gate 7 bước bằng code thuần — 0% phụ thuộc AI.** Hệ thống tự kiểm tra đối chiếu với OpenAPI 3.1: đúng HTTP Method, đúng Path template, đúng định dạng UUID, đúng Request Body bằng `jsonschema` Draft 2020-12, đúng `expected_status`, khớp `rule_hash`, và đặc biệt là quét toàn bộ biến động `{{...}}` xem đã được trích xuất ở bước trước chưa. Kết quả được gắn 3 nhãn rất rõ: **`Valid · Ready`**, **`Warning · Review`** và **`Invalid Schema`**.
>
> **Lớp thứ hai là vòng lặp Auto-Heal.** Nếu phát hiện test nào bị `Invalid Schema` hoặc `Warning` thiếu biến `{{...}}`, hệ thống tự động gói chính xác danh sách lỗi gửi ngược lại cho Gemini sửa rồi kiểm duyệt lại — giúp bộ test đạt **36/36 `Valid`** trước khi lưu DB. Ngoài ra trên trình duyệt, QA vẫn giữ quyền **Human-in-the-loop**: có thể mở sửa JSON trực tiếp rồi bấm **Lưu & Re-Validate**, hoặc **Xóa hàng loạt** bằng 1 cú click."

---

### SLIDE 6 — `03 · EXECUTE (Phần 1)`: Self-Provisioning Data & Chuỗi Chạy Động *(~2 phút · TV 4 — Phạm Quốc Huy)*
> "Bước sang **Pipeline 03 · EXECUTE**, bài toán khó nhất của đề bài là: bộ test **không được phụ thuộc vào seeded fixture cứng**, để chạy lặp nhiều lần trên V1 không bị lỗi `409` và mang sang Backend V2 (DB độc lập) vẫn sống sót.
>
> Cách tụi em giải quyết là **Self-Provisioning 100% — 0 fixture UUID cứng** cho Customer, Cart và Order. Mỗi lượt chạy, Runner tự sinh các biến động `{{unique_email}}`, `{{timestamp}}`, `{{uuid}}`.
>
> Ví dụ trên slide là **Chain B** cho endpoint `POST /api/v1/orders`:
> - Bước 1: gọi `GET /products` rồi dùng `jsonpath-ng` trích `$.items[0].productId`.
> - Bước 2: gọi `POST /customers` bằng `{{unique_email}}` để không bao giờ trùng email `409`, trích `$.customerId`.
> - Bước 3 và 4: tạo giỏ hàng mới `POST /carts`, trích `$.cartId`, rồi thêm sản phẩm qua `PUT /carts/{id}/items`.
> - Bước 5: bắn request chính `POST /orders` và trích `$.orderId`.
>
> Và cuối cùng, trong khối **`finally`**, Runner luôn chạy **Teardown** gọi `POST /api/v1/orders/{{order_id}}/cancel` để hủy đơn ảo về trạng thái **`CLEANED`**, không làm bẩn môi trường test."

---

### SLIDE 7 — `03 · EXECUTE (Phần 2)`: Chấm Điểm 3 Tầng & Explainable UI *(~2 phút · TV 4 — Phạm Quốc Huy)*
> "Khi chạy live trên **Execution Dashboard**, tụi em không chỉ nhìn mỗi HTTP status rồi kết luận Pass/Fail, mà chấm điểm chặt chẽ theo **3 tầng Assertion**:
> - **Tier 1 — HTTP Status:** so sánh mã trạng thái thực tế với `expected_status`.
> - **Tier 2 — Response Schema:** kiểm tra toàn bộ JSON trả về có khớp đúng OpenAPI Response Schema của status code đó không.
> - **Tier 3 — Business State & SRS:** kiểm tra header `Location` với lệnh tạo mới `201`, kiểm tra mã lỗi nghiệp vụ `error.code` với các ca `4xx` (như `VALIDATION_ERROR`, `CART_EMPTY`, `ORDER_ALREADY_CANCELLED`), và gọi thêm `GET` để xác minh dữ liệu đã thực sự lưu đúng trong database.
>
> Đồng thời, giao diện **Explainable UI** phân loại kết quả minh bạch thành 3 nhóm: **`PASS`** (đạt cả 3 tầng), **`UNEXPECTED FAIL`** (request chính chạy được nhưng API trả sai kỳ vọng), và **`SETUP ERROR`** (lỗi ở bước dữ liệu mồi/kết nối — giúp QA không bị nhầm với bug của API). Mọi request, response và bằng chứng đều xem được trực tiếp trên web và lưu trong bảng `postgres.run_logs`."

---

### SLIDE 8 — `04 · MAINTAIN`: Spec-Linked Versioning & Lộ Trình Part 02 (V1 → V2) *(~2 phút · TV 1 — Lê Quốc Khánh)*
> "Với **Pipeline cuối cùng — 04 · MAINTAIN**, tụi em đã thiết kế sẵn nền móng ngay từ Part 01 để sẵn sàng chuyển tiếp sang Part 02 mà không phải đập đi xây lại.
>
> Cụ thể, mỗi test case khi lưu vào DB đều được nhúng sẵn **4 khóa truy vết độc lập**: `stable_key`, `operation_id`, `requirement_id` (`FR-01` đến `FR-10`), cùng `field_path` và dấu vân tay **`SHA-256 rule_hash`**.
>
> Khi bước sang Part 02 với màn hình thứ 4 **Change & Regression**, quy trình sẽ đi đúng 3 mốc của đề bài:
> - **Tuần 5 (Diff):** So sánh Swagger V1 → V2 (5 thay đổi) dựa trên `rule_hash` và cấu trúc schema để tự động khoanh vùng đúng các *Affected Tests*, không phải sinh lại toàn bộ.
> - **Tuần 6 (Lock):** Dùng nút **Lock Impact Forecast** khóa cứng kế hoạch hồi quy trước khi mở Backend V2.
> - **Tuần 7–8 (Live V2):** Chạy live trên Backend V2 thật, kích hoạt thêm nhãn **`INTENTIONAL_INCOMPATIBILITY`** (đã khai báo sẵn trong hệ thống) để đo chính xác **Impact Precision, Recall** và **Missed Changes**."

---

### SLIDE 9 — Kết Quả Thực Nghiệm & Nền Tảng Kỹ Thuật *(~1.5 phút · TV 1 — Lê Quốc Khánh)*
> "Đây là toàn bộ chỉ số nhóm em đo đạc trực tiếp khi chạy live trên `https://minishop.ivshcm.com` cho bản V1 Baseline:
> - Import và parse đủ **10/10 endpoints** của MiniShop V1.
> - Thời gian sinh AI song song 4 luồng chỉ **~10.1 giây** cho toàn bộ endpoints.
> - Qua Static Validation Gate và Auto-Heal đạt **36/36 test cases `Valid`**, **0 `Warning`**, **0 `Invalid`** và **0 fixture UUID cứng**.
> - Độ phủ đạt **100% Endpoint Coverage** và **100% Method Coverage**; **Executable Rate từ 94.4 đến 100%**; và đặc biệt **Reproducibility đạt 100%** khi bấm chạy lặp lại 2 lượt liên tiếp.
>
> Đứng sau bản demo là stack gọn nhẹ gồm **React 19 + Vite + TailwindCSS**, **Python FastAPI + Pydantic v2 + `jsonschema`**, **Gemini API**, **`httpx` + `jsonpath-ng`**, và **Supabase PostgreSQL** (4 bảng riêng ở DB `postgres`, tách biệt hoàn toàn với DB `minishop`). Cả 5 thành viên làm việc song song trên 5 nhánh `feat/*` rồi merge gọn về `dev` mà không xung đột code."

---

### SLIDE 10 — Hạn Chế Hiện Tại & Mời Demo Live Trên Trình Duyệt *(~1.5 phút · TV 1 chuyển sang TV 5 Demo)*
> "Nhóm em cũng thẳng thắn nhìn nhận **2 hạn chế hiện tại** cần cải thiện tiếp:
> - Thứ nhất là giới hạn quota ngày của Gemini Free Tier — hiện đã giảm thiểu bằng cơ chế tự động failover giữa các model, nhưng khi dùng quy mô lớn sẽ cần Paid key hoặc gom batch prompt.
> - Thứ hai là Runner chạy tuần tự để giữ tính xác định nên chưa bao phủ nhóm kịch bản *race condition* bắn đồng thời nhiều request cùng lúc như `TX-02` đến `TX-05` trong SRS.
>
> Tổng kết lại, ở Challenge #1 nhóm em đã hoàn thiện một công cụ chạy thật trên trình duyệt, dữ liệu độc lập cho V1 → V2, kết quả minh bạch và lặp lại 100%.
>
> Ngay sau đây, tụi em xin chuyển sang phần **Demo Live 4 bước trực tiếp trên trình duyệt tại `http://localhost:5173/`**: (1) Import 10 endpoints, (2) Sinh AI & Validate trong ~10 giây, (3) Chạy live trên Backend V1 xem 3 tầng Assertion & Teardown, và (4) Chạy lặp lại lần 2 kèm mở bảng `run_logs` trên Supabase. Em xin mời bạn **Lê Đình Chinh** bắt đầu phần demo ạ — và sau demo nhóm rất mong nhận được câu hỏi Q&A từ thầy/cô và anh mentor!"

---

## 3. Kịch Bản Thao Tác Demo Live 4 Bước (`http://localhost:5173/` · TV 5 — Lê Đình Chinh)

1. **Bước 1 (`API Explorer` — ~1.5 phút):** Chỉ đèn **Backend FastAPI** xanh → bấm **Import & Parse** `https://minishop.ivshcm.com/openapi.json` → hiện `10/10 endpoints` → bấm xem `POST /api/v1/orders` (Schema, Rules & `rule_hash`).
2. **Bước 2 (`AI Test Case Studio` — ~2 phút):** Bấm **Sinh AI Test (Tất cả)** (~10s) → chỉ 4 thẻ KPI (`Valid`, `Warning`, `Invalid`), mã `FR-01..FR-10`, lọc theo loại test → bấm **Sửa JSON** 1 ca → **Lưu & Re-Validate**.
3. **Bước 3 (`Execution Dashboard` — ~2.5 phút):** Bấm **Chạy trên Backend V1** → chỉ 7 thẻ KPI (`Executable Rate`, `Endpoint Coverage 100%`, `Method Coverage 100%`) → mở rộng 1 ca `POST /api/v1/orders` có **`CLEANED`** (chỉ 3 tầng + Request/Response JSON) và 1 ca Negative (`422`/`404`).
4. **Bước 4 (`Reproducibility` & DB — ~2 phút):** Bấm **Chạy toàn bộ** lần 2 chứng minh kết quả khớp nhau → mở VS Code Database Client chạy `SELECT ... FROM postgres.run_logs` và `SELECT ... FROM minishop.customers ORDER BY created_at DESC LIMIT 10;`.

---

## 4. Bộ Câu Trả Lời Nhanh Khi Hỏi Đáp (Q&A)

1. **Em đóng góp gì cho dự án? (TV 1 — Lê Quốc Khánh):**
   > Chốt kiến trúc 4 pipeline, viết toàn bộ Pydantic v2 Contracts (`contracts.py`), dựng 4 bảng DB Supabase (`models.py`, `database.py`), tầng `crud.py`, khung 3 router API & `main.py` để 4 bạn code song song không conflict, quản lý merge 5 nhánh `feat/*` về `dev`, và test E2E đối chiếu SRS (bỏ fixture cứng, tách `SETUP ERROR`, chống trùng, tối ưu chạy song song ~10s).
2. **Tại sao không để AI sinh thẳng `pytest` / JS script?**
   > Code tự do khó validate trước khi chạy, khó sửa trên UI và khó diff V1→V2. `DeclarativeTestSpec (JSON)` tách dữ liệu khỏi Runner giúp chạy Static Validation Gate, sửa trên web và gắn `rule_hash`.
3. **Sao nhiều teardown ghi `SKIPPED`?**
   > Vì MiniShop V1 thật không có API `DELETE` cho Customer/Cart mà chỉ có `POST /orders/{orderId}/cancel`. Hệ thống ràng buộc AI chỉ gắn teardown với API có thật trong OpenAPI; các ca `GET`, `Negative` hoặc tài nguyên không có API xóa sẽ chủ động đánh dấu `SKIPPED`.
4. **Làm sao đảm bảo sang Backend V2 (DB độc lập) test vẫn chạy?**
   > `0` fixture UUID cứng cho Customer/Cart/Order; mọi test stateful tự **self-provision** từ đầu (`GET /products` + `{{unique_email}}` + tạo Cart/Order) nên sang DB V2 vẫn tạo được trạng thái tương đương.
5. **Nếu chưa có Backend (W6) hoặc không có Swagger thì sao?**
   > Chưa có Backend (W6): vẫn import Swagger offline, sinh test, chạy Static Gate, diff V1→V2 & khóa forecast (hoặc gắn Mock Server). Không có Swagger: chỉ cần thêm Input Adapter (Postman/SRS → `EndpointSpec`) là dùng lại 100% pipeline phía sau.
