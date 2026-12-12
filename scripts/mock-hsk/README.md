# Đề mô phỏng HSK 2.0

Chạy `node scripts/upgrade-mock-exams.mjs` từ thư mục gốc. Sau đó chạy `node tools/test-mock-skills.mjs` và `node tools/audit-mock-exams.mjs`.

Các tệp trong `assets/data/mock-tests/archive` lưu đề và khóa chấm ban đầu cho các bài đang làm dở. Không ghi đè chúng khi tạo đề mới. Nếu đổi nội dung sau khi phát hành, lưu cả đề và khóa chấm của phiên bản hiện hành, cập nhật cách chọn phiên bản ở trình duyệt và API chấm viết.

- Dữ liệu nội bộ gồm từ vựng HSK 2, hội thoại Cam tập 1–2, ví dụ trong giáo trình HSK 3–4, bài đọc HSK 5 bài 1–25 và HSK 6 bài 11–35. Phần Nghe dùng âm thanh đã có.
- Mỗi dòng trong ngân hàng là một bản ghi, các trường phân cách bằng dấu `|`. Trong writing.txt, trường đầu là đáp án có khoảng trắng chia thẻ, các trường sau là những trật tự khác được chấp nhận. Trong errors.txt, ba trường lần lượt là câu sai, câu sửa và lời giải.
- Tham khảo cấu trúc [HSK 4 câu 56–65](https://www.chinesetest.cn/userfiles/file/HSK4.pdf), [HSK 6 câu 51–60](https://www.chinesetest.cn/userfiles/file/HSK6.pdf) và [trọng số phần Viết](https://www.chinesetest.cn/userfiles/file/HSK-pingfen.pdf). Điểm luyện tập dùng trọng số trực tiếp, không quy đổi theo phân bố điểm của kỳ thi.
