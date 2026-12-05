# Thông báo nguồn dữ liệu bên thứ ba

## 《通用规范汉字表》

Danh sách 8.105 chữ và phân cấp 3.500 / 3.000 / 1.605 được đối chiếu theo
《通用规范汉字表》 do Bộ Giáo dục và Ủy ban Công tác Ngôn ngữ Văn tự Nhà nước
Trung Quốc công bố năm 2013.

Nguồn chính thức: https://www.moe.gov.cn/jyb_sjzl/ziliao/A19/201306/t20130601_186002.html

## Unicode Unihan

Pinyin chuẩn của bảng được lấy từ trường `kTGHZ2013`; nghĩa tiếng Anh và âm
Hán–Việt bổ trợ lấy từ Unicode Unihan Readings.

- Tài liệu: https://www.unicode.org/reports/tr38/
- Điều khoản: https://www.unicode.org/license.txt

## CVDICT

Nghĩa tiếng Việt được tổng hợp từ CVDICT – Chinese–Vietnamese Dictionary,
tác giả Phong Phan. CVDICT được phát hành theo giấy phép Creative Commons
Attribution-ShareAlike 4.0 International (CC BY-SA 4.0) và dựa trên CC-CEDICT.

- Dự án: https://github.com/ph0ngp/CVDICT
- Giấy phép: https://creativecommons.org/licenses/by-sa/4.0/

Tệp dữ liệu bổ sung do dự án này tạo từ CVDICT tiếp tục được phân phối theo
CC BY-SA 4.0. Dữ liệu từ điển gốc của project không bị thay thế hoặc sửa đổi.

### Từ vựng HSK 2026 bổ sung

Tệp `assets/data/tang-thu-cac/hsk-2026-dictionary-additions.json` dùng danh sách
từ HSK 2026 hiện có của dự án để chọn các mục còn thiếu trong Tàng Thư Các.
Các mục CVDICT giữ chữ giản thể, chuyển pinyin số sang dấu thanh và nhóm nghĩa
theo cách đọc. Các mục có cờ `editorial` do Cam & Coca biên soạn.

- [Bản dữ liệu CVDICT đã dùng](https://github.com/ph0ngp/CVDICT/blob/c379d909e308343a247e51619f7839a2060a271c/CVDICT.u8)
- [CC-CEDICT, nguồn gốc của CVDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict)
- [CC BY-SA 4.0 cho dữ liệu bổ sung](https://creativecommons.org/licenses/by-sa/4.0/)

Tạo lại tệp bằng lệnh `python scripts/build-hsk-dictionary-additions.py /path/to/CVDICT.u8`.
