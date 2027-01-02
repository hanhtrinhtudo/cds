# Ma trận dọn dẹp tối giản CDS (2027-01-02)

Phạm vi: PR #4/Preview TEST. Không xóa dữ liệu, không merge, không Production.

## Đã bỏ/gộp

| Khu vực | Bỏ/gộp | Lý do |
|---|---|---|
| Khám phá | Thẻ Trợ lý AI; nav Pháp luật/Tin tức/Hỏi AI trùng trong thư viện | Hỏi AI đã là mục chính; Tin tức/Pháp luật đã có thẻ lối vào |
| Chất lượng người học | Tab Tổng quan/Thảo luận; nút Báo cáo chất lượng | Trùng Trang chủ/Hồ sơ/bài thu hoạch; báo cáo là việc quản trị |
| Trang chủ | Kết quả gần nhất | Trùng Hồ sơ, dễ nhập nhằng loại điểm |
| Học tập | Chú thích dài về mở/tải file | Rút thành một câu hành động |
| Ôn tập | Nhãn Hình thức tự luyện; khối Kiến thức trọng tâm | Thẻ lựa chọn tự rõ; nội dung đã ở Học tập |
| AI | Mục Công cụ trong menu ⋮; dòng hướng dẫn màn trống | Nút + là lối vào duy nhất; màn trống chỉ còn câu hỏi |
| Tổ chức giáo dục | Đoạn intro nghiệp vụ không hiển thị; nhãn Danh sách/Bài giảng tổ chức giáo dục dài | Một nhãn ngắn cho mỗi mục |
| Kho tri thức | Nguồn/phiên bản/hiệu lực/đơn vị/đối tượng/số ký tự trên từng dòng; nút Lập chỉ mục lại riêng | Chỉ giữ trạng thái AI, số đoạn, trạng thái duyệt; Kiểm tra lại đồng thời lập chỉ mục lại |
| Thư viện | Chú thích dài trong dropzone | Chỉ còn “Tự kiểm tra AI và lập chỉ mục.” |
| Admin | Khối Theo dõi tiến độ; render admin-quality trả null; tab Bài giảng trùng ở Kế hoạch; lớp Thao tác thêm bọc một nút | Bài giảng chỉ ở Tổ chức giáo dục; nút Chỉnh sửa hiện thẳng khi được sửa |
| Thư viện phát hành | Sửa lọc người học bỏ qua fileId | Tài liệu upload một chạm đã phát hành phải hiện trong Học tập |

## Giữ nguyên

- Nghiệp vụ kế hoạch, bài giảng, thư viện, lớp tương tác, tình huống, sổ đăng ký, phúc tra, nhiệm vụ nghị quyết.
- RBAC, duyệt/phát hành, chặn phát hành tài liệu AI chưa đạt, file riêng tư.
- Kiểm tra chính thức một lượt, kiểm tra lại sau bồi dưỡng, lịch sử kết quả, báo cáo.
- AI hai chế độ, citation [S#], Nguồn tham khảo không trùng, cảnh báo không nhập nội dung mật.
- Upload Thư viện một chạm, Kho tri thức chung, AI chỉ lấy 3–5 đoạn liên quan.
- Thông báo lỗi tải phân biệt với chưa có dữ liệu; không hiển thị 0 giả.

## Kiểm chứng cần live

- Admin desktop/mobile: Tổ chức giáo dục → Bài giảng/Thư viện/Kho tri thức; Chất lượng; Báo cáo.
- Người học desktop/mobile: Trang chủ, Học tập, Ôn tập, Kiểm tra, Hồ sơ, Hỏi AI, Khám phá.
- Không tràn ngang, không mất nút duyệt/phát hành/kiểm tra, người học không thấy chức năng Admin.
