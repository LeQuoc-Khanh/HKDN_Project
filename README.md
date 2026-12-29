# API Lab · HKDN_Project

Giải nén trước khi chạy. Trên máy Huy, mở Start.cmd và giữ cửa sổ lệnh trong lúc demo. Bản đã build hoạt động cùng FastAPI tại http://127.0.0.1:5186/ và dùng SQLite riêng khi không đặt DATABASE_URL. Nhấn Ctrl+C để dừng. Để đổi cổng, đặt biến LAB_PORT trước khi chạy.

Bản dựa trên dev 4a0d160. Không kèm khóa, database, nhật ký hay node_modules. Máy khác cần Python 3.12 và cài các thư viện bằng python -m pip install -r backend/requirements.txt. Cấu hình GEMINI_API_KEY trong backend/.env nếu dùng Gemini. Giữ file này riêng tư. Khi sửa frontend, vào frontend chạy npm ci và npm run build rồi tải lại trang.

## Demo TV4

- Báo cáo mẫu lấy từ docs/mock_data/execution_result_mock.json. Lọc Fail rồi mở dòng 409/422 để giải thích giỏ hàng đã đóng. Số liệu mẫu không chứng minh kết quả chạy thật.
- API Explorer → Import & Parse từ OpenAPI của nhóm → chọn API và sinh test. Xem lại mục tiêu trong Cấu hình của Dashboard trước khi chạy.
- AI Test Case Studio → chọn một test hợp lệ → Chạy trên Backend V1. Chỉ chạy trên môi trường thử được phép vì request có thể thay đổi dữ liệu. Khi không tích dòng nào, Studio dùng tất cả dòng đang hiển thị. Dashboard có nút chạy toàn bộ.
- Dashboard hiển thị kết quả thực, 3 tầng, teardown và lịch sử. CSV chứa chỉ số của cả lượt chạy, không chứa nội dung request hoặc response. Tỷ lệ đạt tính trên tổng số test. Thời gian trung bình tính từ latency_ms của mọi kết quả, kể cả lỗi ghi nhận 0 ms.
- Tích hợp lại bản dev ban đầu bằng cách so sánh frontend/src/App.tsx, index.css, sample.json và ba file trong pages. Không cần thay code backend trong dự án gốc. serve.py và Start.cmd chỉ dùng cho cách chạy gộp.
