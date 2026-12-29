import rows from './topics.json';

const names = [
  'Sentence elements',
  'Questions and negatives',
  'Subject–verb agreement',
  'There and it',
  'Word order',
  'Sentence boundaries',
  'Countable and uncountable nouns',
  'Articles',
  'Quantifiers',
  'Pronouns and possession',
  'Distributives',
  'Complex noun phrases',
  'Present simple and continuous',
  'Past simple and continuous',
  'Present perfect and past simple',
  'Perfect simple and continuous',
  'Past perfect',
  'Future forms',
  'Modal verbs',
  'Modal deduction',
  'Gerunds and infinitives',
  'Changes in meaning',
  'Passive voice',
  'Causative forms',
  'Adjectives and adverbs',
  'Time and place prepositions',
  'Dependent prepositions',
  'Comparatives and superlatives',
  'Equality and degree',
  'Degree and result',
  'Coordinating clauses',
  'Cause and concession',
  'Time and purpose',
  'Relative clauses',
  'Noun clauses and indirect questions',
  'Reduced clauses and participles',
  'Zero and first conditionals',
  'Second conditional',
  'Third and mixed conditionals',
  'Wish and if only',
  'Reported speech',
  'Inversion and emphasis',
  'Trends and figures',
  'Data comparisons',
  'Processes and changes',
  'Hedging',
  'Cohesion and reference',
  'Parallelism and editing',
];
export const topics = rows.map(([code, group, title, goal, example, prior], i) => ({
  code,
  group,
  title,
  goal,
  example,
  prior: prior === '–' ? [] : prior.split(', '),
  english: names[i],
  version: 1,
}));
export const byCode = new Map(topics.map((t) => [t.code, t]));
export const groups = Array.from(new Set(topics.map((t) => t.group)));
export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

type Lesson = { rule: string; pair: [string, string][]; mistake: string; fix: string; note: string; next: string };
export const lessons: Record<string, Lesson> = {
  S03: {
    rule: 'Khi tả chi phí, hãy tìm danh từ chính trước cụm of. Động từ hòa hợp với danh từ này. Thử bỏ phần bổ nghĩa rồi đọc lại câu.',
    pair: [
      ['The cost of the new books is high.', 'Một khoản chi phí nên dùng is.'],
      ['The prices of the new books are high.', 'Nhiều mức giá nên dùng are.'],
    ],
    mistake: 'The list of tasks are on my desk.',
    fix: 'The list of tasks is on my desk.',
    note: 'List là số ít. Với tỷ lệ, cần xét thứ được đo. So sánh “Half of the water is gone” với “Half of the students are absent”.',
    next: 'N06',
  },
  N02: {
    rule: 'Khi kể về một người hoặc vật lần đầu, dùng a hoặc an với danh từ đếm được số ít. Chọn the khi người nghe xác định được đối tượng. Bỏ mạo từ khi nói chung về một loại ở số nhiều.',
    pair: [
      [
        'A student borrowed a book. The book was about space.',
        'Lần nhắc thứ hai, ta biết chính xác cuốn sách nào.',
      ],
      ['Books about space are popular here.', 'Nói chung về sách chủ đề vũ trụ.'],
    ],
    mistake: 'She studies at an university in Huế.',
    fix: 'She studies at a university in Huế.',
    note: 'Chọn theo âm đầu. University bắt đầu bằng âm /j/ nên dùng a, còn hour có h câm nên dùng an.',
    next: 'N01',
  },
  T03: {
    rule: 'Xác định khoảng thời gian đã khép lại hay còn nối với hiện tại. Quá khứ đơn dùng động từ dạng quá khứ. Hiện tại hoàn thành dùng have hoặc has đi với quá khứ phân từ.',
    pair: [
      ['I lived in Huế for three years before I moved to Hà Nội.', 'Khoảng sống ở Huế đã kết thúc.'],
      ['I have lived in Huế for three years and I still live here.', 'Người nói vẫn sống ở Huế.'],
    ],
    mistake: 'I have submitted the report yesterday.',
    fix: 'I submitted the report yesterday.',
    note: 'Yesterday đã kết thúc. Cụm for three years dùng được với cả hai thì. Khi mô tả biểu đồ, kiểm tra xem mốc cuối có phải hiện tại hay không.',
    next: 'A01',
  },
  V03: {
    rule: 'Khi hai động từ đi cùng nhau, động từ đầu quyết định dạng theo sau. Học theo cụm như enjoy doing, avoid doing, decide to do và plan to do.',
    pair: [
      ['I enjoy reading after dinner.', 'Enjoy đi với V-ing để nói về một sở thích.'],
      ['I decided to read after dinner.', 'Decide đi với to V để nói về một quyết định.'],
    ],
    mistake: 'We avoided to drive at night.',
    fix: 'We avoided driving at night.',
    note: 'Sau avoid dùng V-ing. Một số động từ nhận cả hai dạng nhưng ý nghĩa thay đổi, chẳng hạn stop.',
    next: 'V04',
  },
  C02: {
    rule: 'Để nêu nguyên nhân, dùng because với mệnh đề hoặc because of với cụm danh từ. Để nói về kết quả trái dự đoán, chọn although với mệnh đề hoặc despite với cụm danh từ hay V-ing.',
    pair: [
      ['Because it was raining, we stayed inside.', 'Trời mưa là lý do ở trong nhà.'],
      ['Despite the rain, we played outside.', 'Trời mưa nhưng ta vẫn chơi ngoài trời.'],
    ],
    mistake: 'Despite it was cold, we walked home.',
    fix: 'Although it was cold, we walked home.',
    note: 'It was cold có đủ chủ ngữ và động từ. Có thể giữ despite bằng cách đổi phần theo sau thành the cold.',
    next: 'C01',
  },
  C04: {
    rule: 'Nếu phần bổ sung giúp xác định đúng người hay vật đang nói đến, viết liền với danh từ. Nếu người đọc đã biết đối tượng, dùng dấu phẩy để tách thông tin thêm.',
    pair: [
      ['The students who arrived early got seats.', 'Chỉ nhóm học sinh đến sớm có chỗ.'],
      ['The students, who arrived early, got seats.', 'Cả nhóm đã xác định đều đến sớm và có chỗ.'],
    ],
    mistake: 'Mai, that teaches maths, lives nearby.',
    fix: 'Mai, who teaches maths, lives nearby.',
    note: 'Trong mệnh đề bổ sung, dùng who cho người hoặc which cho vật. Không dùng that và không lược bỏ đại từ quan hệ ở đây.',
    next: 'C06',
  },
};
