-- 052: Mẫu "Món & nhóm" của khảo sát — lưu cây nhóm + danh sách món (theo catalog) để workshop khác áp dụng nhanh.
-- Dùng chung mọi workshop. structure = {groups:[{key,parent_key,title,short_title,tint}], items:[{item_type,source_id,group_key,display_name}]}.
-- Ảnh riêng của món (image_override_url) KHÔNG lưu trong mẫu (file gắn với từng khảo sát). Chạy lặp lại an toàn.
CREATE TABLE IF NOT EXISTS survey_structure_templates (
    id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
    name        text NOT NULL,
    description text,
    structure   jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by  uuid REFERENCES admin_users(id) ON DELETE SET NULL,
    updated_by  uuid REFERENCES admin_users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_survey_structure_templates_name ON survey_structure_templates (lower(name));
