import { WRITING_CONTENT_PLANS } from "./writing-content-plan.mjs";

export const LESSON_CONFIGS = {
  hsk1: {
    level: "hsk1",
    label: "HSK1 - Sơ cấp",
    description: "Giao tiếp sinh hoạt hằng ngày",
    lessons: [
      { lessonId: 1, title: "Gia đình và đồ dùng quanh em", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 的 để nối người sở hữu với đồ vật.","zh":"这是我的杯子。","py":"Zhè shì wǒ de bēizi.","vi":"Đây là cốc của tôi."} },
      { lessonId: 2, title: "Ăn uống, gọi điện và xem phim", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Đặt phương tiện sau 坐 khi nói cách di chuyển.","zh":"我坐出租车。","py":"Wǒ zuò chūzūchē.","vi":"Tôi đi taxi."} },
      { lessonId: 3, title: "Hỏi giá và thời gian chờ", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Đặt 多少钱 sau món đồ cần hỏi giá.","zh":"这本书多少钱？","py":"Zhè běn shū duōshao qián?","vi":"Quyển sách này giá bao nhiêu?"} },
      { lessonId: 4, title: "Cảm xúc và hoạt động thường ngày", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 很 giữa chủ ngữ và tính từ khi miêu tả.","zh":"我很高兴。","py":"Wǒ hěn gāoxìng.","vi":"Tôi rất vui."} },
      { lessonId: 5, title: "Về nhà và hỏi số lượng", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 几 trước lượng từ để hỏi số lượng nhỏ.","zh":"你家有几口人？","py":"Nǐ jiā yǒu jǐ kǒu rén?","vi":"Nhà bạn có mấy người?"} },
      { lessonId: 6, title: "Nhiệt độ và giá cả", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Khi nói giá, đặt 块 giữa số tiền và 钱.","zh":"这个苹果两块钱。","py":"Zhège píngguǒ liǎng kuài qián.","vi":"Quả táo này giá hai tệ."} },
      { lessonId: 7, title: "Hỏi tên và nơi đến", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Đặt từ hỏi vào vị trí của thông tin cần biết.","zh":"你要去哪儿？","py":"Nǐ yào qù nǎr?","vi":"Bạn muốn đi đâu?"} },
      { lessonId: 8, title: "Giới thiệu bạn bè và người thân", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 是 để giới thiệu quan hệ giữa hai người.","zh":"她是我的朋友。","py":"Tā shì wǒ de péngyou.","vi":"Cô ấy là bạn của tôi."} },
      { lessonId: 9, title: "Hỏi đường và đi mua sắm", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 在 trước địa điểm để nói vị trí.","zh":"商店在前面。","py":"Shāngdiàn zài qiánmiàn.","vi":"Cửa hàng ở phía trước."} },
      { lessonId: 10, title: "Câu hỏi về người, vật và thời gian", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 谁 khi câu trả lời là một người.","zh":"谁是你的老师？","py":"Shéi shì nǐ de lǎoshī?","vi":"Ai là giáo viên của bạn?"} },
      { lessonId: 11, title: "Tuổi tác, thời tiết và bạn học", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Đặt 岁 sau số tuổi, không cần thêm 是.","zh":"她十岁。","py":"Tā shí suì.","vi":"Cô bé mười tuổi."} },
      { lessonId: 12, title: "Gọi điện và hẹn buổi chiều", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Đặt thời gian trước động từ chính.","zh":"我们下午去。","py":"Wǒmen xiàwǔ qù.","vi":"Chúng tôi đi vào buổi chiều."} },
      { lessonId: 13, title: "Học tập và viết thư", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 正在 trước động từ cho hành động đang diễn ra.","zh":"我正在写信。","py":"Wǒ zhèngzài xiě xìn.","vi":"Tôi đang viết thư."} },
      { lessonId: 14, title: "Hỏi thăm và đi khám bệnh", vocabularyCount: 10, sentenceCount: 10, guide: {"tip":"Dùng 怎么了 để hỏi điều gì vừa xảy ra.","zh":"你怎么了？","py":"Nǐ zěnme le?","vi":"Bạn sao thế?"} },
      { lessonId: 15, title: "Nơi ở và việc đã làm hôm qua", vocabularyCount: 9, sentenceCount: 9, guide: {"tip":"Đặt 了 sau động từ để diễn tả hành động hoàn tất.","zh":"我昨天写了三个字。","py":"Wǒ zuótiān xiě le sān ge zì.","vi":"Hôm qua tôi đã viết ba chữ."} }
    ]
  },
  hsk2: {
    level: "hsk2",
    label: "HSK2 - Sơ cấp",
    description: "Từ vựng và mẫu câu nền tảng",
    lessons: createPlannedLessons("hsk2", 20)
  },
  hsk3: {
    level: "hsk3",
    label: "HSK3 - Sơ cấp",
    description: "Diễn đạt chủ đề quen thuộc",
    lessons: createPlannedLessons("hsk3", 30)
  },
  hsk4: {
    level: "hsk4",
    label: "HSK4 - Trung cấp",
    description: "Giao tiếp linh hoạt hơn",
    lessons: createPlannedLessons("hsk4", 40)
  },
  hsk5: createEvenConfig("hsk5", "HSK5 - Cao cấp", "Đọc hiểu và thảo luận mở rộng", WRITING_CONTENT_PLANS.hsk5.map((item) => item[1]), 40),
  hsk6: createEvenConfig("hsk6", "HSK6 - Cao cấp", "Nâng cao phản xạ ngôn ngữ", WRITING_CONTENT_PLANS.hsk6.map((item) => item[1]), 50)
};

function createPlannedLessons(level, vocabularyCount) {
  return WRITING_CONTENT_PLANS[level].map(([, title], index) => ({
    lessonId: index + 1,
    title,
    vocabularyCount,
    sentenceCount: 10
  }));
}

function createEvenConfig(level, label, description, topics, vocabularyCount) {
  return {
    level,
    label,
    description,
    splitEvenly: true,
    lessons: topics.map((title, index) => ({
      lessonId: index + 1,
      title,
      vocabularyCount,
      sentenceCount: 10
    }))
  };
}

export function getLessonConfig(level) {
  const key = String(level || "").toLowerCase();
  return LESSON_CONFIGS[key];
}
