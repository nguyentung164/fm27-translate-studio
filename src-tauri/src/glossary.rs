use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GlossaryTerm {
    pub en: String,
    pub vi: String,
    pub category: String,
    pub note: String,
}

pub fn default_fm_glossary() -> Vec<GlossaryTerm> {
    let raw: &[(&str, &str, &str, &str)] = &[
        // Player Attributes - Technical
        ("Finishing", "Dứt điểm", "Chỉ số", "Chỉ số dứt điểm"),
        ("First Touch", "Đỡ bước một", "Chỉ số", "Khả năng khống chế bóng"),
        ("Dribbling", "Rê bóng", "Chỉ số", ""),
        ("Passing", "Chuyền bóng", "Chỉ số", ""),
        ("Crossing", "Tạt bóng", "Chỉ số", ""),
        ("Heading", "Đánh đầu", "Chỉ số", ""),
        ("Long Shots", "Sút xa", "Chỉ số", ""),
        ("Marking", "Kèm người", "Chỉ số", ""),
        ("Tackling", "Xoạc bóng", "Chỉ số", ""),
        ("Technique", "Kỹ thuật", "Chỉ số", ""),
        ("Free Kick Taking", "Đá phạt", "Chỉ số", ""),
        ("Penalty Taking", "Đá phạt đền", "Chỉ số", ""),
        ("Corners", "Phạt góc", "Chỉ số", ""),
        // Player Attributes - Mental
        ("Aggression", "Quyết liệt", "Chỉ số", ""),
        ("Anticipation", "Phán đoán", "Chỉ số", ""),
        ("Bravery", "Dũng cảm", "Chỉ số", ""),
        ("Composure", "Bình tĩnh", "Chỉ số", ""),
        ("Concentration", "Tập trung", "Chỉ số", ""),
        ("Decisions", "Ra quyết định", "Chỉ số", ""),
        ("Determination", "Quyết tâm", "Chỉ số", ""),
        ("Flair", "Ngẫu hứng", "Chỉ số", ""),
        ("Leadership", "Lãnh đạo", "Chỉ số", ""),
        ("Off The Ball", "Di chuyển không bóng", "Chỉ số", ""),
        ("Positioning", "Chọn vị trí", "Chỉ số", "Phòng ngự"),
        ("Teamwork", "Đồng đội", "Chỉ số", ""),
        ("Vision", "Tầm nhìn", "Chỉ số", ""),
        ("Work Rate", "Tỷ lệ hoạt động", "Chỉ số", ""),
        // Player Attributes - Physical
        ("Acceleration", "Tăng tốc", "Chỉ số", ""),
        ("Agility", "Khéo léo", "Chỉ số", ""),
        ("Balance", "Thăng bằng", "Chỉ số", ""),
        ("Jumping Reach", "Khả năng bật cao", "Chỉ số", ""),
        ("Natural Fitness", "Thể lực tự nhiên", "Chỉ số", ""),
        ("Pace", "Tốc độ", "Chỉ số", ""),
        ("Stamina", "Sức bền", "Chỉ số", ""),
        ("Strength", "Sức mạnh", "Chỉ số", ""),
        // Tactics & Roles
        ("Set Pieces", "Tình huống cố định", "Chiến thuật", ""),
        ("Squad Planner", "Hoạch định đội hình", "Chiến thuật", ""),
        ("Counter-Press", "Phản công ngay lập tức", "Chiến thuật", "Gegenpress"),
        ("Transition", "Chuyển trạng thái", "Chiến thuật", ""),
        ("In Possession", "Khi có bóng", "Chiến thuật", ""),
        ("Out of Possession", "Khi mất bóng", "Chiến thuật", ""),
        ("Mentality", "Tâm lý thi đấu", "Chiến thuật", ""),
        ("Inverted Wing-Back", "Hậu vệ biên bó vào trong", "Vai trò", "IWB"),
        ("Inside Forward", "Tiền đạo cánh bó vào trong", "Vai trò", "IF"),
        ("Deep-Lying Playmaker", "Tiền vệ kiến thiết lùi sâu", "Vai trò", "DLP"),
        ("Box-to-Box Midfielder", "Tiền vệ con thoi", "Vai trò", "BBM"),
        ("Sweeper Keeper", "Thủ môn quét", "Vai trò", "SK"),
        ("Ball Playing Defender", "Trung vệ chơi chân", "Vai trò", "BPD"),
        ("Advanced Forward", "Tiền đạo cắm dâng cao", "Vai trò", "AF"),
        ("Pressing Forward", "Tiền đạo áp sát", "Vai trò", "PF"),
        // Transfers & Contracts
        ("Release Clause", "Điều khoản giải phóng", "Chuyển nhượng", ""),
        ("Transfer Budget", "Ngân quỹ chuyển nhượng", "Tài chính", ""),
        ("Wage Budget", "Quỹ lương", "Tài chính", ""),
        ("Shortlist", "Danh sách theo dõi", "Chuyển nhượng", ""),
        ("On Loan", "Đang được cho mượn", "Chuyển nhượng", ""),
        ("Loaned Out", "Cho mượn đi", "Chuyển nhượng", ""),
        ("Loaned In", "Mượn về", "Chuyển nhượng", ""),
        ("Work Permit", "Giấy phép lao động", "Chuyển nhượng", ""),
        ("Homegrown", "Cây nhà lá vườn", "Đăng ký", "HG"),
        ("Squad Registration", "Đăng ký đội hình", "Đăng ký", ""),
        ("Playing Time", "Thời lượng thi đấu", "Hợp đồng", ""),
        ("Star Player", "Cầu thủ ngôi sao", "Hợp đồng", ""),
        ("Important Player", "Cầu thủ trụ cột", "Hợp đồng", ""),
        ("Regular Starter", "Đá chính thường xuyên", "Hợp đồng", ""),
        ("Squad Player", "Cầu thủ xoay tua", "Hợp đồng", ""),
        ("Impact Sub", "Dự bị chiến lược", "Hợp đồng", ""),
        ("Breakthrough Prospect", "Tài năng đột phá", "Hợp đồng", ""),
        // Club & UI
        ("Data Hub", "Trung tâm Dữ liệu", "Giao diện", ""),
        ("Dynamics", "Nội bộ đội bóng", "Giao diện", ""),
        ("Youth Intake", "Lứa cầu thủ trẻ mới", "CLB", ""),
        ("Board Confidence", "Niềm tin ban lãnh đạo", "CLB", ""),
        ("Supporter Confidence", "Niềm tin người hâm mộ", "CLB", ""),
        ("Match Sharpness", "Cảm giác bóng", "Thể trạng", ""),
        ("Condition", "Thể lực", "Thể trạng", ""),
        ("Morale", "Tinh thần", "Tâm lý", ""),
        ("Clean Sheet", "Giữ sạch lưới", "Trận đấu", ""),
        ("Expected Goals", "Bàn thắng kỳ vọng (xG)", "Dữ liệu", ""),
    ];

    raw.iter()
        .map(|(en, vi, cat, note)| GlossaryTerm {
            en: (*en).to_string(),
            vi: (*vi).to_string(),
            category: (*cat).to_string(),
            note: (*note).to_string(),
        })
        .collect()
}
