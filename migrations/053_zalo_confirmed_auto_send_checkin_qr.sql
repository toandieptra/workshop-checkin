-- 053: Mẫu tin Zalo tự gửi khi đăng ký được xác nhận + mẫu "Xác nhận đăng ký kèm QR check-in".
-- Block mới "checkin_qr" (không cần cột DB): khi gửi, mỗi khách nhận ảnh QR riêng để nhân viên quét check-in.
-- Chạy lặp lại an toàn (deploy-nas.sh chạy lại mọi migration mỗi lần deploy).

ALTER TABLE zalo_templates
  ADD COLUMN IF NOT EXISTS auto_send_confirmed BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN zalo_templates.auto_send_confirmed IS
  'Tự động xếp hàng gửi mẫu tin khi đăng ký của khách được xác nhận (tự động hoặc do nhân viên).';

-- Mẫu tin gợi ý: tạo ở trạng thái NHÁP, chưa bật tự gửi — người quản lý xem lại rồi mới bật.
-- Chỉ tạo một lần; nếu đã có (kể cả đã lưu trữ / đổi nội dung) thì giữ nguyên.
INSERT INTO zalo_templates (name, description, content_blocks, status, auto_send_new_guest, auto_send_confirmed, auto_send_checkin)
SELECT
  'Xác nhận đăng ký workshop (kèm QR check-in)',
  'Gửi khi đăng ký được xác nhận. Kèm mã QR riêng của khách để nhân viên quét check-in tại quầy.',
  jsonb_build_array(
    jsonb_build_object(
      'type', 'text',
      'text', E'Chào anh/chị {{full_name}},\n\nBan tổ chức xác nhận anh/chị đã đăng ký tham gia {{workshop_name}}.\n- Thời gian: {{workshop_time}} ngày {{workshop_date}}\n- Địa điểm: {{workshop_location}}\n- Số khách đăng ký: {{party_size}}\n\nMã QR bên dưới là mã check-in riêng của anh/chị. Khi đến sự kiện, anh/chị vui lòng đưa mã này cho nhân viên tại quầy để check-in nhanh. Hẹn gặp anh/chị tại workshop!'
    ),
    jsonb_build_object(
      'type', 'checkin_qr',
      'caption', 'Mã QR check-in của {{full_name}} - {{workshop_name}}. Vui lòng không chia sẻ mã này cho người khác.'
    )
  ),
  'draft', FALSE, FALSE, FALSE
WHERE NOT EXISTS (
  SELECT 1 FROM zalo_templates WHERE name = 'Xác nhận đăng ký workshop (kèm QR check-in)'
);
