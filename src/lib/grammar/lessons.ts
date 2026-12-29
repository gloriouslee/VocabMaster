type Lesson = { rule: string; pair: [string, string][]; mistake: string; fix: string; note: string };

export const lessons: Record<string, Lesson> = {
  S01: {
    rule: 'Tìm người hoặc vật được nói đến để xác định chủ ngữ. Sau đó tìm động từ cho biết chủ ngữ làm gì hoặc ở trạng thái nào. Khi phần mô tả là tính từ hay danh từ, tiếng Anh thường cần động từ nối như be, kể cả khi tiếng Việt có thể bỏ từ “là”.',
    pair: [
      ['Lan opens the shop at seven.', 'Lan là chủ ngữ, opens diễn tả hành động và the shop là tân ngữ chịu tác động.'],
      ['The shop is open at seven.', 'The shop là chủ ngữ. Open ở đây là tính từ chỉ trạng thái, còn is là động từ nối.'],
    ],
    mistake: 'The classroom very quiet today.',
    fix: 'The classroom is very quiet today.',
    note: 'Very chỉ bổ nghĩa cho quiet. Thêm is để nối chủ ngữ số ít với đặc điểm của nó. Nếu kể chuyện hôm qua, đổi is thành was.',
  },
  S02: {
    rule: 'Với động từ thường ở hiện tại đơn và quá khứ đơn, dùng do, does hoặc did để hỏi hay phủ định. Khi trợ động từ đã mang dấu hiệu thì và ngôi, giữ động từ chính ở dạng nguyên mẫu. Nếu câu đã có be hoặc động từ khuyết thiếu, đảo từ đó lên trước chủ ngữ để hỏi hoặc thêm not phía sau để phủ định.',
    pair: [
      ['Does Minh work here? He does not work here anymore.', 'Does đi với Minh và he nên cả hai câu đều giữ nguyên work.'],
      ['Is Minh at home? He is not at home yet.', 'Is tự đứng trước Minh trong câu hỏi và đứng trước not trong câu trả lời.'],
    ],
    mistake: 'Did you sent the email?',
    fix: 'Did you send the email?',
    note: 'Did đã đánh dấu quá khứ. Riêng khi từ hỏi làm chủ ngữ, ta có thể hỏi trực tiếp “Who sent the email?”',
  },
  S03: {
    rule: 'Khi tả chi phí, hãy tìm danh từ chính trước cụm of. Động từ hòa hợp với danh từ này. Thử bỏ phần bổ nghĩa rồi đọc lại câu.',
    pair: [
      ['The cost of the new books is high.', 'Một khoản chi phí nên dùng is.'],
      ['The prices of the new books are high.', 'Nhiều mức giá nên dùng are.'],
    ],
    mistake: 'The list of tasks are on my desk.',
    fix: 'The list of tasks is on my desk.',
    note: 'List là số ít. Với tỷ lệ, cần xét thứ được đo. So sánh “Half of the water is gone” với “Half of the students are absent”.',
  },
  S04: {
    rule: 'Dùng there + be + cụm danh từ để giới thiệu người hoặc vật có mặt ở đâu đó. Trong văn viết, chọn is hay are theo danh từ theo sau. Dùng it + be + tính từ + to V để nhận xét về một việc. It cũng làm chủ ngữ khi nói về giờ giấc hoặc thời tiết.',
    pair: [
      ['There are two ways to reach the island.', 'Câu giới thiệu hai cách ra đảo. Two ways ở số nhiều nên dùng are.'],
      ['It is faster to take the ferry.', 'Đi phà là việc được đánh giá. It giữ vị trí chủ ngữ để đưa nhận xét faster lên trước.'],
    ],
    mistake: 'There is difficult to find a seat here.',
    fix: 'It is difficult to find a seat here.',
    note: 'Difficult là lời nhận xét về việc tìm chỗ. Nếu muốn thông báo chỗ trống còn ít, có thể viết “There are only a few seats left”.',
  },
  S05: {
    rule: 'Trong trật tự thông thường, đặt trạng từ tần suất như often trước động từ chính, sau be hoặc sau trợ động từ đầu tiên. Giữ động từ và tân ngữ ngắn liền nhau. Khi có cả nơi chốn và thời gian ở cuối câu, thường nêu nơi chốn trước.',
    pair: [
      ['I usually read the news on the train in the morning.', 'Usually đứng trước read. Sau tân ngữ the news là nơi đọc rồi đến thời gian đọc.'],
      ['I am often on the train before seven.', 'Khi am là động từ chính, often đứng sau am.'],
    ],
    mistake: 'She reads often the news at breakfast.',
    fix: 'She often reads the news at breakfast.',
    note: 'Đưa often lên trước reads để giữ reads the news liền nhau. Với thì hoàn thành, có thể viết “She has often read the news aloud”.',
  },
  S06: {
    rule: 'Trong văn viết, kiểm tra xem mỗi câu có ít nhất một mệnh đề đứng độc lập được hay chưa. Mệnh đề bắt đầu bằng because hoặc although thường cần một mệnh đề chính. Nếu hai vế đều đứng riêng được, hãy dùng dấu chấm hoặc nối bằng dấu phẩy và liên từ phù hợp.',
    pair: [
      ['Because the lift was broken, we took the stairs.', 'Vế đầu chỉ nêu lý do. We took the stairs hoàn thành ý và có thể đứng riêng.'],
      ['The lift was broken, so we took the stairs.', 'Hai vế đều là câu hoàn chỉnh. So cho biết vế sau là kết quả.'],
    ],
    mistake: 'The shop was closed, we went home.',
    fix: 'The shop was closed. We went home.',
    note: 'Chỉ một dấu phẩy chưa đủ để nối hai câu độc lập này. Nếu muốn làm rõ quan hệ nguyên nhân và kết quả, có thể viết “The shop was closed, so we went home”.',
  },
  N01: {
    rule: 'Nếu có thể đếm từng cá thể, dùng a hoặc an cho một cá thể chưa xác định và dùng số nhiều khi có từ hai trở lên. Với danh từ không đếm được như advice hay furniture, muốn nêu số lượng cụ thể thì đếm theo đơn vị như a piece of hoặc theo vật chứa.',
    pair: [
      ['We ordered two bowls of rice.', 'Ta đếm bát nên bowls mang đuôi số nhiều. Rice vẫn giữ nguyên.'],
      ['We ordered two coffees and some water.', 'Ở quán, two coffees được hiểu là hai suất cà phê. Some water chỉ một lượng nước chưa xác định.'],
    ],
    mistake: 'She gave me three useful advices.',
    fix: 'She gave me three useful pieces of advice.',
    note: 'Trong nghĩa “lời khuyên”, advice không đếm được. Có thể dùng three tips nếu muốn diễn đạt gọn hơn.',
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
  },
  N03: {
    rule: 'Dùng many và few với danh từ đếm được số nhiều, much và little với danh từ không đếm được. Trong câu hỏi về lượng, chọn how many hoặc how much. Thêm a trước few hoặc little để nhấn mạnh vẫn còn một ít. Bỏ a thường gợi ý rằng lượng đó ít hơn mong muốn.',
    pair: [
      ['We have a few seats left, so you can join us.', 'Vẫn còn vài ghế. Với few seats left, người nói sẽ nhấn mạnh rằng ghế sắp hết.'],
      ['We have little time left, so let’s take a taxi.', 'Thời gian còn lại rất ít. A little time sẽ nhấn vào khoảng thời gian vẫn còn.'],
    ],
    mistake: 'How much chairs do we need?',
    fix: 'How many chairs do we need?',
    note: 'Chairs đếm được và ở số nhiều. Nếu hỏi cần bao nhiêu không gian để kê ghế, dùng “How much space do we need?”',
  },
  N04: {
    rule: 'Chọn đại từ theo vai trò trong câu. Dùng she làm chủ ngữ, her làm tân ngữ hoặc đứng trước danh từ để chỉ sở hữu. Hers thay cho cả cụm danh từ sở hữu. Khi hành động quay về chính chủ ngữ, dùng dạng phản thân như herself.',
    pair: [
      ['She lent me her bike. The blue one is hers.', 'She là người cho mượn, me là người nhận. Her cần bike đi sau, còn hers đứng riêng được.'],
      ['She taught herself to ride it.', 'Người dạy và người học là cùng một người nên dùng herself. It thay cho chiếc xe.'],
    ],
    mistake: 'The coach spoke to Mai and I.',
    fix: 'The coach spoke to Mai and me.',
    note: 'Sau giới từ to cần dạng tân ngữ. Thử bỏ Mai and để thấy cụm còn lại là spoke to me.',
  },
  N05: {
    rule: 'Each nhấn vào từng cá thể, every bao quát mọi thành viên. Cả hai đi với danh từ đếm được số ít và động từ số ít. Với hai đối tượng, both chỉ cả hai, either chỉ một trong hai và neither loại cả hai. Trong văn viết trang trọng, dùng động từ số ít sau either of hoặc neither of.',
    pair: [
      ['Each room has a desk. Every room has a window.', 'Câu đầu xét riêng từng phòng. Câu sau khẳng định tất cả các phòng đều có cửa sổ.'],
      ['Both routes are safe. Either route takes an hour.', 'Both đi với routes và are. Chọn đường nào trong hai đường cũng mất một giờ nên dùng either route và takes.'],
    ],
    mistake: 'Neither routes goes through town.',
    fix: 'Neither route goes through town.',
    note: 'Sau neither dùng danh từ số ít. Nếu muốn giữ routes, viết “Neither of the routes goes through town”. Tương tự, có thể dùng each of the rooms hoặc every one of the rooms.',
  },
  N06: {
    rule: 'Trong cụm danh từ dài, tìm từ gọi tên đối tượng chính. Các tính từ và danh từ phía trước thường phân loại đối tượng. Cụm giới từ hoặc mệnh đề quan hệ phía sau giúp xác định rõ hơn. Tạm bỏ các phần bổ nghĩa để kiểm tra chủ ngữ và động từ.',
    pair: [
      ['The new bus stop near the schools is busy.', 'Cụm cốt lõi là the stop. Bus cho biết loại điểm dừng, near the schools cho biết vị trí.'],
      ['The buses that stop near the school are crowded.', 'Lần này buses là danh từ trung tâm. That stop near the school mô tả những xe nào.'],
    ],
    mistake: 'The box of old photos on the shelves are mine.',
    fix: 'The box of old photos on the shelves is mine.',
    note: 'Đọc gọn thành “The box is mine”. Cả photos và shelves đều nằm trong phần bổ nghĩa nên không quyết định dạng của be.',
  },
  T01: {
    rule: 'Dùng hiện tại đơn cho thói quen, sự thật và trạng thái. Với he, she hoặc it, động từ thường thêm -s hoặc -es. Dùng am, is hoặc are + V-ing cho việc đang diễn ra hay tình huống tạm thời quanh hiện tại, kể cả khi việc đó không diễn ra đúng lúc nói.',
    pair: [
      ['Hà works at the library on Fridays.', 'On Fridays cho biết lịch làm việc lặp lại. Works đi với Hà ở ngôi thứ ba số ít.'],
      ['Hà is working at the museum this month.', 'Đây là công việc tạm thời trong tháng này. Có thể nói câu này lúc Hà đang nghỉ trưa.'],
    ],
    mistake: 'I am knowing the answer now.',
    fix: 'I know the answer now.',
    note: 'Know diễn tả trạng thái biết nên thường dùng hiện tại đơn. Từ now không tự quyết định thì của câu.',
  },
  T02: {
    rule: 'Chọn một mốc trong quá khứ. Dùng was hoặc were + V-ing để nhìn vào giữa hoạt động đang diễn ra ở mốc đó. Dùng quá khứ đơn để kể sự kiện xảy ra tại mốc ấy hoặc các việc nối tiếp nhau. Một sự kiện xen vào chưa chắc đã làm hoạt động kia dừng hẳn.',
    pair: [
      ['I was making tea when Mai arrived.', 'Lúc Mai đến, tôi đã bắt đầu pha trà và vẫn đang pha.'],
      ['When Mai arrived, I made tea.', 'Theo trình tự kể tự nhiên, Mai đến rồi tôi mới pha trà.'],
    ],
    mistake: 'We were wait for the bus when it started to rain.',
    fix: 'We were waiting for the bus when it started to rain.',
    note: 'Sau were cần waiting để dựng bối cảnh. Started đánh dấu thời điểm trời bắt đầu mưa.',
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
  },
  T04: {
    rule: 'Dùng have hoặc has + quá khứ phân từ để nhấn vào kết quả hoặc số việc đã hoàn tất. Dùng have hoặc has + been + V-ing để nhấn vào quá trình kéo dài đến hiện tại hoặc vừa kết thúc và còn dấu vết. For nêu độ dài, since nêu mốc bắt đầu.',
    pair: [
      ['It’s only ten, and I’ve already painted three chairs this morning.', 'Mới mười giờ sáng và người nói đã sơn xong ba chiếc ghế. Trọng tâm là số ghế hoàn tất.'],
      ['I’ve been painting chairs all morning.', 'Trọng tâm là hoạt động suốt buổi sáng. Ta chưa biết người nói đã sơn xong bao nhiêu ghế.'],
    ],
    mistake: 'I have been knowing her since 2020.',
    fix: 'I have known her since 2020.',
    note: 'Với trạng thái quen biết kéo dài, dùng have known. Cùng có since 2020, một hoạt động như học đàn vẫn có thể dùng have been learning.',
  },
  T05: {
    rule: 'Đặt mình ở một mốc quá khứ rồi nhìn ngược về việc xảy ra trước đó. Dùng had + quá khứ phân từ cho việc có trước và quá khứ đơn cho mốc sau. Khi chỉ kể lần lượt những sự kiện đã rõ thứ tự, thường chỉ cần quá khứ đơn.',
    pair: [
      ['When we reached the platform, the train had left.', 'Tàu đã rời ga trước khi chúng tôi tới sân ga. Chúng tôi lỡ tàu.'],
      ['When we reached the platform, the train left.', 'Trong cách kể này, tàu rời ga đúng lúc hoặc ngay sau khi chúng tôi tới.'],
    ],
    mistake: 'By the time I called, she had went home.',
    fix: 'By the time I called, she had gone home.',
    note: 'Go có dạng quá khứ đơn là went và quá khứ phân từ là gone. Sau had cần gone, dù việc về nhà được kể ở vế sau.',
  },
  T06: {
    rule: 'Chọn dạng tương lai theo điều muốn nhấn mạnh. Will + động từ nguyên mẫu thường diễn tả quyết định ngay lúc nói, lời hứa hoặc dự đoán. Be going to + động từ nguyên mẫu nêu dự định có sẵn hoặc dự đoán dựa trên dấu hiệu hiện tại. Hiện tại tiếp diễn thường diễn tả việc đã thu xếp cụ thể.',
    pair: [
      ['The phone is ringing. I’ll answer it.', 'Người nói quyết định nghe máy ngay khi nghe chuông.'],
      ['Look at those clouds. It’s going to rain.', 'Những đám mây là căn cứ hiện tại cho dự đoán. Với dự định có sẵn, có thể nói “I’m going to buy an umbrella”.'],
      ['I’m meeting An outside the cinema at six.', 'Hai người đã hẹn giờ và địa điểm. Mốc at six giúp người nghe hiểu đây là cuộc hẹn sắp tới.'],
    ],
    mistake: 'We will to call you tonight.',
    fix: 'We will call you tonight.',
    note: 'Sau will dùng nguyên mẫu không có to. Nếu muốn nhấn mạnh kế hoạch có từ trước, có thể nói “We’re going to call you tonight”.',
  },
  V01: {
    rule: 'Sau các động từ khuyết thiếu như should và must, dùng động từ nguyên mẫu không có to. Should đưa ra lời khuyên, must nêu yêu cầu bắt buộc. Khi phủ định, phân biệt điều bị cấm với điều được tùy chọn bằng cách hỏi xem người nghe có được phép làm hay không.',
    pair: [
      ['You should arrive early, but you must bring your ID.', 'Đến sớm là lời khuyên. Mang giấy tờ là điều kiện bắt buộc.'],
      ['You mustn’t take photos, but you don’t have to turn off your phone.', 'Chụp ảnh bị cấm. Tắt điện thoại là tùy chọn nên có thể để máy bật.'],
    ],
    mistake: 'You must to wear a helmet.',
    fix: 'You must wear a helmet.',
    note: 'Bỏ to sau must. Nếu dùng have để diễn đạt nghĩa vụ, giữ to trong “You have to wear a helmet”.',
  },
  V02: {
    rule: 'Khi suy luận từ dấu hiệu, dùng must nếu gần như chắc đúng, might hoặc could nếu còn nhiều khả năng và can’t nếu thấy điều đó khó có thể đúng. Để nói về hiện tại, theo sau bằng động từ nguyên mẫu. Để suy đoán về việc đã xảy ra, thêm have + quá khứ phân từ.',
    pair: [
      ['The lights are on. Someone might be inside.', 'Đèn sáng gợi ra một khả năng hiện tại. Đèn cũng có thể được hẹn giờ nên người nói còn dè dặt.'],
      ['I can hear Linh singing upstairs. She must be home.', 'Người nói nhận ra giọng Linh nên rất tin vào kết luận hiện tại.'],
      ['The door was locked from the inside. He can’t have left through it.', 'Can’t have left bác bỏ một khả năng trong quá khứ dựa trên tình trạng cửa.'],
    ],
    mistake: 'She must has missed the bus.',
    fix: 'She must have missed the bus.',
    note: 'Sau must luôn dùng have, kể cả với she. Missed là quá khứ phân từ diễn tả việc lỡ xe đã xảy ra.',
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
  },
  V04: {
    rule: 'Với stop, V-ing gọi tên việc dừng lại còn to V cho biết mục đích của việc tạm dừng. Với remember, V-ing gợi lại một trải nghiệm còn to V nói về việc nhớ phải làm. Với try, V-ing nêu cách làm thử còn to V nhấn vào nỗ lực.',
    pair: [
      ['I stopped texting. I stopped to text Mai.', 'Câu đầu nghĩa là tôi ngừng nhắn tin. Câu sau nghĩa là tôi tạm dừng việc đang làm để nhắn cho Mai.'],
      ['I remember locking the gate. I remembered to lock the gate.', 'Câu đầu gợi lại ký ức khóa cổng. Câu sau cho biết tôi đã nhớ thực hiện việc cần làm.'],
      ['Try restarting the laptop. I tried to restart it, but the button was stuck.', 'Người đầu đề xuất một cách xử lý. Người sau đã cố thực hiện nhưng nút bị kẹt.'],
    ],
    mistake: 'Remember locking the door before you leave tomorrow.',
    fix: 'Remember to lock the door before you leave tomorrow.',
    note: 'Đây là lời nhắc về việc ngày mai nên dùng remember to lock. Khi kể lại ký ức, có thể nói “I remember locking the door yesterday”.',
  },
  V05: {
    rule: 'Dùng bị động khi muốn đặt đối tượng chịu tác động lên đầu câu. Đưa tân ngữ lên làm chủ ngữ, chia be theo thì và chủ ngữ mới, rồi thêm quá khứ phân từ. Chỉ thêm by và người thực hiện khi thông tin đó hữu ích.',
    pair: [
      ['The team checks the pumps daily. The pumps are checked daily.', 'Are giữ thì hiện tại đơn và hòa hợp với pumps. Người kiểm tra có thể được lược đi.'],
      ['The team was repairing the pump. The pump was being repaired.', 'Was being giữ ý công việc đang diễn ra trong quá khứ. Repaired là quá khứ phân từ.'],
    ],
    mistake: 'The results will announced tomorrow.',
    fix: 'The results will be announced tomorrow.',
    note: 'Sau will cần be để tạo bị động. Dạng chủ động tương ứng là “The judges will announce the results tomorrow”.',
  },
  V06: {
    rule: 'Khi thu xếp để người khác làm việc gì, dùng have hoặc get + vật + quá khứ phân từ. Chia have hay get theo thời điểm. Khi nêu người thực hiện, dùng have + người + động từ nguyên mẫu hoặc get + người + to V.',
    pair: [
      ['I fixed my bike yesterday. I had my bike fixed yesterday.', 'Ở câu đầu tôi tự sửa xe. Ở câu sau tôi nhờ người khác sửa và không nêu tên người đó.'],
      ['I had Nam check the brakes. I got Nam to check the brakes.', 'Nam là người kiểm tra phanh. Get đi với to check và có thể gợi ý tôi đã thuyết phục Nam.'],
    ],
    mistake: 'We had the technician to install the printer.',
    fix: 'We had the technician install the printer.',
    note: 'Sau had và tên người thực hiện, dùng install. Khi chuyển trọng tâm sang máy in, viết “We had the printer installed”.',
  },
  M01: {
    rule: 'Tính từ mô tả danh từ và có thể đứng sau động từ nối như be, seem, look hoặc taste để mô tả chủ ngữ. Trạng từ bổ nghĩa cho hành động, tính từ hoặc trạng từ khác. Hãy xét xem từ cần điền mô tả một đặc điểm hay cách ai đó làm việc gì.',
    pair: [
      ['The soup tastes good.', 'Taste nối the soup với đặc điểm good. Món súp có vị ngon.'],
      ['The chef tastes the soup carefully.', 'Ở đây tastes là hành động nếm. Carefully mô tả cách đầu bếp nếm súp.'],
    ],
    mistake: 'The instructions seem clearly.',
    fix: 'The instructions seem clear.',
    note: 'Sau seem, từ cần dùng mô tả instructions nên chọn clear. Khi mô tả cách giải thích, dùng “She explained the instructions clearly”.',
  },
  M02: {
    rule: 'Về thời gian, dùng at với giờ, on với ngày cụ thể và in với tháng, năm hoặc buổi trong ngày. For chỉ độ dài, since chỉ mốc bắt đầu của một khoảng kéo dài đến mốc đang xét. Về nơi chốn, at xem địa điểm như một điểm hẹn, in nhấn vào bên trong và on chỉ bề mặt.',
    pair: [
      ['Meet me at the station at nine on Monday morning.', 'Nhà ga là điểm hẹn, chín giờ là thời điểm và sáng thứ Hai gắn với ngày cụ thể nên dùng on.'],
      ['I’m in the waiting room. My bag is on the bench.', 'In đặt người nói bên trong phòng chờ. On chỉ vị trí chiếc túi trên mặt ghế.'],
    ],
    mistake: 'I’ve been here since two hours.',
    fix: 'I’ve been here for two hours.',
    note: 'Two hours là khoảng thời gian. Nếu muốn nêu giờ bắt đầu, có thể viết “I’ve been here since seven”.',
  },
  M03: {
    rule: 'Học giới từ cùng từ đi trước như depend on, interested in và responsible for. Sau giới từ có thể đặt danh từ, đại từ hoặc V-ing. To trong look forward to là giới từ. To trong plan to lại đánh dấu động từ nguyên mẫu.',
    pair: [
      ['We look forward to meeting the team.', 'Có thể thay meeting the team bằng danh từ the meeting. To vẫn thuộc cụm look forward to.'],
      ['We plan to meet the team on Friday.', 'Plan to đi với động từ nguyên mẫu meet để diễn tả dự định.'],
    ],
    mistake: 'She is interested in learn Spanish.',
    fix: 'She is interested in learning Spanish.',
    note: 'Sau in, dùng learning để gọi tên hoạt động. Nếu chuyển sang danh từ, có thể viết “She is interested in Spanish”.',
  },
  M04: {
    rule: 'Dùng dạng so sánh hơn với than để đối chiếu hai đối tượng và so sánh nhất để nêu vị trí trong một nhóm. Tính từ ngắn thường thêm -er hoặc -est. Tính từ dài thường đi với more hoặc most. Một số từ đổi hẳn dạng như good, better, best.',
    pair: [
      ['The train is faster than the bus.', 'So sánh tốc độ của hai phương tiện. Fast thêm -er và đối tượng thứ hai đứng sau than.'],
      ['This is the most reliable train on the line.', 'Đang xét cả nhóm tàu trên tuyến. Reliable đi với the most để chỉ vị trí cao nhất.'],
    ],
    mistake: 'This route is more shorter than the old one.',
    fix: 'This route is shorter than the old one.',
    note: 'Shorter đã biểu thị so sánh hơn nên bỏ more. The old one thay cho the old route để hai vế cùng nói về tuyến đường.',
  },
  M05: {
    rule: 'Dùng as + tính từ hoặc trạng từ nguyên dạng + as để diễn tả ngang bằng. Đặt twice hoặc half trước cụm này để chỉ tỷ lệ. Với so sánh hơn, dùng slightly cho chênh lệch nhỏ và far cho chênh lệch lớn.',
    pair: [
      ['Room A is twice as wide as Room B.', 'Nếu phòng B rộng 3 mét thì phòng A rộng 6 mét. Tỷ lệ chỉ áp dụng cho chiều rộng.'],
      ['Room A is slightly longer but far brighter than Room B.', 'Chiều dài chỉ nhỉnh hơn một chút, còn độ sáng khác biệt rõ rệt. Cả hai tính từ đều ở dạng so sánh hơn.'],
    ],
    mistake: 'This bag is as heavier as mine.',
    fix: 'This bag is as heavy as mine.',
    note: 'Giữa hai từ as dùng heavy. Nếu muốn nói túi này nặng hơn một chút, viết “This bag is slightly heavier than mine”.',
  },
  M06: {
    rule: 'Too + tính từ + to V cho biết một mức độ vượt ngưỡng khiến việc gì đó khó thực hiện. Enough đứng sau tính từ nhưng trước danh từ để chỉ mức đủ. Để nêu kết quả bằng một mệnh đề, dùng so + tính từ hoặc trạng từ + that, hoặc such + cụm danh từ + that.',
    pair: [
      ['The shelf is too high for me to reach. My brother is tall enough to reach it.', 'Kệ quá cao với tôi nhưng anh tôi đủ cao để với tới. Với danh từ, có thể nói “We have enough space for a ladder”.'],
      ['It was so hot that we stayed inside. It was such a hot day that we stayed inside.', 'So đi với hot. Such đi với cả cụm a hot day. Hai câu nêu cùng một kết quả.'],
    ],
    mistake: 'The box is enough small to fit in my bag.',
    fix: 'The box is small enough to fit in my bag.',
    note: 'Vì small là tính từ, đặt enough phía sau. Khi mô tả sức chứa bằng danh từ, viết “My bag has enough room for the box”.',
  },
  C01: {
    rule: 'Khi hai vế đều có thể đứng thành câu riêng, thường đặt dấu phẩy trước liên từ nối hai vế. Dùng and để thêm ý, but để nêu tương phản, or để đưa ra lựa chọn và so để dẫn đến kết quả. Nếu hai động từ ngắn cùng chung chủ ngữ, thường có thể bỏ chủ ngữ thứ hai và dấu phẩy.',
    pair: [
      ['I packed the bags, and Mai booked the tickets.', 'Hai người làm hai việc. Nếu một người làm cả hai, có thể viết “I packed the bags and booked the tickets”.'],
      ['We could take a taxi, or we could wait for the bus.', 'Or mở ra hai lựa chọn. Nếu muốn nêu trở ngại, có thể viết “We wanted a taxi, but none were available”.'],
    ],
    mistake: 'The bus was late we took a taxi.',
    fix: 'The bus was late, so we took a taxi.',
    note: 'Cả hai vế đều có chủ ngữ và động từ. Dấu phẩy cùng so cho biết việc đi taxi là kết quả của việc xe buýt đến muộn.',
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
  },
  C03: {
    rule: 'When nêu thời điểm, until nêu mốc một hành động kéo dài tới và as soon as nhấn mạnh việc tiếp theo xảy ra ngay lập tức. Khi nói về tương lai, thường dùng hiện tại đơn trong mệnh đề thời gian. Để diễn tả mục đích, dùng so that + chủ ngữ + can hoặc could + động từ nguyên mẫu.',
    pair: [
      ['I’ll wait here until you arrive. I’ll call you as soon as I see the bus.', 'Việc chờ kéo dài tới lúc bạn đến. Cuộc gọi sẽ diễn ra ngay khi tôi thấy xe.'],
      ['I wrote down the address so that my driver could find the house.', 'So that giới thiệu mục đích ghi địa chỉ. Người ghi là tôi, người cần tìm nhà là tài xế.'],
    ],
    mistake: 'I’ll send the file when I will get home.',
    fix: 'I’ll send the file when I get home.',
    note: 'When ở đây có nghĩa “khi”. Trong câu hỏi gián tiếp về thời điểm, vẫn có thể dùng will như trong “I don’t know when I’ll get home”.',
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
  },
  C05: {
    rule: 'Một mệnh đề có thể làm tân ngữ của know, ask hoặc wonder. Dùng that để dẫn một nhận định, giữ từ hỏi như where hoặc why khi hỏi thông tin, và dùng if hoặc whether cho câu hỏi có hoặc không. Trong mệnh đề phụ, đặt chủ ngữ trước động từ như trong câu kể.',
    pair: [
      ['Where does the train stop? Do you know where the train stops?', 'Câu hỏi trực tiếp dùng does. Trong phần hỏi gián tiếp, bỏ does và chia stops theo the train.'],
      ['Is the shop open? I wonder whether the shop is open.', 'Whether thay cho tín hiệu hỏi có hoặc không. The shop đứng trước is. Cả câu là lời tự hỏi nên kết thúc bằng dấu chấm.'],
    ],
    mistake: 'Could you tell me where is the exit?',
    fix: 'Could you tell me where the exit is?',
    note: 'Phần Could you tell me đã mang trật tự câu hỏi. Trong phần còn lại, dùng the exit is. Khi khẳng định, có thể nói “I know that the exit is nearby”.',
  },
  C06: {
    rule: 'Khi rút gọn mệnh đề quan hệ mà đại từ quan hệ làm chủ ngữ, dùng V-ing cho nghĩa chủ động và quá khứ phân từ cho nghĩa bị động nếu vẫn giữ được ý ban đầu. Với cụm phân từ đứng đầu câu, kiểm tra xem chủ ngữ ngay sau dấu phẩy có đúng là đối tượng được mô tả hay không.',
    pair: [
      ['The people waiting outside have tickets.', 'Waiting outside thay cho who are waiting outside. Chính những người này đang chờ.'],
      ['The tickets sold online include a meal.', 'Sold online thay cho that were sold online. Vé là đối tượng được bán.'],
    ],
    mistake: 'Walking home, the rain soaked my shoes.',
    fix: 'Walking home, I got my shoes wet in the rain.',
    note: 'Người đi bộ là tôi. Đặt I ngay sau dấu phẩy để gắn cụm mở đầu đúng chủ thể. Cũng có thể viết “While I was walking home, the rain soaked my shoes”.',
  },
  H01: {
    rule: 'Khi nói về quy luật hoặc thói quen, dùng điều kiện loại 0 với hiện tại đơn ở cả hai vế. Khi nói về một khả năng cụ thể trong tương lai, dùng loại 1 với if + hiện tại đơn và will + động từ nguyên mẫu ở vế kết quả. Có thể thay will bằng might để giảm độ chắc chắn.',
    pair: [
      ['If it rains, we play indoors.', 'Đây là cách cả nhóm thường xử lý mỗi lần trời mưa. Có thể hiểu if theo nghĩa “mỗi khi”.'],
      ['If it rains tomorrow, we’ll play indoors.', 'Câu này nêu kế hoạch cho một ngày cụ thể. Người nói chưa biết mai có mưa hay không.'],
    ],
    mistake: 'If the train will arrive early, I’ll call you.',
    fix: 'If the train arrives early, I’ll call you.',
    note: 'Với điều kiện thông thường về tương lai, dùng arrives sau if. Khi đổi thứ tự hai vế, thường bỏ dấu phẩy trong “I’ll call you if the train arrives early”.',
  },
  H02: {
    rule: 'Dùng if + quá khứ đơn và would + động từ nguyên mẫu để hình dung một tình huống trái với hiện tại hoặc ít có khả năng xảy ra. Dạng quá khứ ở đây tạo khoảng cách với thực tế. Dùng could cho khả năng và might cho một hệ quả chưa chắc chắn.',
    pair: [
      ['If I lived closer, I would cycle to work.', 'Hiện tại nhà tôi ở xa. Việc đi xe đạp là hệ quả tưởng tượng nếu khoảng cách thay đổi.'],
      ['If I were you, I would take the earlier train.', 'Người nói đặt mình vào vị trí người nghe để khuyên. Were thường được dùng với mọi ngôi trong giả định trang trọng.'],
    ],
    mistake: 'If I would have more time, I would learn to cook.',
    fix: 'If I had more time, I would learn to cook.',
    note: 'Trong giả định này, đặt had sau if và dành would cho kết quả. Nếu người nói thấy có khả năng sắp xếp được thời gian, có thể dùng “If I have more time tomorrow, I’ll cook”.',
  },
  H03: {
    rule: 'Xác định riêng thời điểm của điều kiện và hệ quả. Với một điều đã không xảy ra trong quá khứ, dùng if + had + quá khứ phân từ. Nếu hệ quả cũng thuộc quá khứ, dùng would have + quá khứ phân từ. Nếu hệ quả còn ở hiện tại, dùng would + động từ nguyên mẫu.',
    pair: [
      ['If I had accepted the job, I would have moved to Huế last year.', 'Tôi đã từ chối việc đó. Kết quả giả định là chuyển nhà vào năm trước, một thời điểm đã qua.'],
      ['If I had accepted the job, I would live in Huế now.', 'Vẫn là quyết định trong quá khứ, nhưng điều đang hình dung là nơi ở hiện tại.'],
      ['If I spoke French, I would have understood yesterday’s talk.', 'Chiều kết hợp ngược lại cũng có thể xảy ra. Việc tôi không biết tiếng Pháp là tình trạng kéo dài, còn buổi nói chuyện đã kết thúc.'],
    ],
    mistake: 'If we had left earlier, we would have catch the train.',
    fix: 'If we had left earlier, we would have caught the train.',
    note: 'Sau would have dùng quá khứ phân từ caught. Nếu đang hình dung vị trí hiện tại, có thể đổi vế sau thành “we would be on the train now”.',
  },
  H04: {
    rule: 'Dùng wish hoặc if only + quá khứ đơn để ước hiện tại khác đi. Với điều nuối tiếc đã xảy ra, lùi thêm một bước bằng had + quá khứ phân từ. If only thường diễn tả cảm xúc mạnh hơn. Khi mong ai đó thay đổi một hành vi, có thể dùng wish + would.',
    pair: [
      ['I wish I knew her number.', 'Hiện giờ tôi không biết số của cô ấy. Knew ở đây diễn tả điều ước hiện tại.'],
      ['If only I had saved her number yesterday!', 'Hôm qua tôi đã không lưu số. Had saved cho thấy cơ hội đó đã qua.'],
    ],
    mistake: 'I wish I have more free time right now.',
    fix: 'I wish I had more free time right now.',
    note: 'Had là quá khứ đơn của have nhưng điều ước hướng đến hiện tại. Để nói về mong muốn người khác thay đổi, có thể viết “I wish they would call before visiting”.',
  },
  H05: {
    rule: 'Khi thuật lại lời nói, xác định ai đang kể, kể cho ai và vào lúc nào. Đổi đại từ và từ chỉ thời gian theo góc nhìn mới. Sau said hoặc told ở quá khứ, thường lùi hiện tại đơn về quá khứ đơn, am/is về was và will về would. Nếu thông tin vẫn đúng, có thể giữ thì hiện tại.',
    pair: [
      ['On Monday, Mai said, “I’ll bring my laptop tomorrow.”', 'I và my chỉ Mai. Vì Mai nói vào thứ Hai, tomorrow là thứ Ba.'],
      ['Mai said on Monday that she would bring her laptop the next day.', 'Giả sử ta kể lại vào thứ Sáu. She và her vẫn chỉ Mai. The next day tính từ thứ Hai và would diễn tả tương lai nhìn từ lúc Mai nói.'],
    ],
    mistake: 'Mai told that she was busy.',
    fix: 'Mai told me that she was busy.',
    note: 'Khi thuật lại lời nói bằng told, nêu người nghe ngay phía sau. Nếu không cần nêu người nghe, viết “Mai said that she was busy”.',
  },
  H06: {
    rule: 'Để nhấn mạnh trong văn phong trang trọng, có thể đưa never, rarely hoặc not until… lên đầu câu rồi đảo trợ động từ lên trước chủ ngữ ở mệnh đề chính. Nếu câu chỉ có động từ thường ở hiện tại đơn hoặc quá khứ đơn, thêm do, does hoặc did và đưa động từ chính về nguyên mẫu.',
    pair: [
      ['I have never seen such a clear sky. Never have I seen such a clear sky.', 'Câu đã có have nên chỉ cần đưa have lên trước I. Seen giữ nguyên.'],
      ['Not until the lights went out did we notice the stars.', 'Giữ nguyên trật tự trong phần chỉ thời gian the lights went out. Đảo ở mệnh đề chính với did we notice.'],
    ],
    mistake: 'Rarely she takes a taxi.',
    fix: 'Rarely does she take a taxi.',
    note: 'Dùng does cho she ở hiện tại đơn và đổi takes thành take. Khi đặt rarely ở vị trí thông thường, viết “She rarely takes a taxi”.',
  },
  A01: {
    rule: 'Đọc đơn vị và hai đầu trục thời gian trước khi chọn thì. Dùng quá khứ đơn cho giai đoạn đã khép lại, hiện tại hoàn thành cho thay đổi tính đến nay và is projected to cho dự báo. Sau rise hoặc fall, from nêu mức đầu, to nêu mức cuối và by nêu độ thay đổi.',
    pair: [
      ['The recycling rate rose from 40% in 2018 to 50% in 2022.', 'Giai đoạn đã kết thúc. Tỷ lệ cuối là 50%, cao hơn mức đầu 10 điểm phần trăm.'],
      ['The recycling rate rose by 10 percentage points, a 25% increase relative to its initial level.', 'Lấy 50 trừ 40 được 10 điểm phần trăm. Để tính mức tăng tương đối, chia 10 cho 40 rồi nhân 100, được 25%.'],
    ],
    mistake: 'The rate rose by 40% to 50%, a gain of 10 percentage points.',
    fix: 'The rate rose from 40% to 50%, a gain of 10 percentage points.',
    note: '40% là mức ban đầu nên dùng from. Nếu số cuối là dự báo, có thể viết “The rate is projected to reach 50% by 2030”.',
  },
  A02: {
    rule: 'Trước khi viết câu so sánh, kiểm tra hai vế có cùng đại lượng, đơn vị và mốc thời gian phù hợp hay không. Khi tránh lặp danh từ, dùng that thay cho danh từ số ít hoặc không đếm được và those thay cho danh từ số nhiều. Giữ cụm phía sau để người đọc biết mỗi số liệu thuộc nhóm nào.',
    pair: [
      ['In 2024, the average rent in District A was higher than that in District B.', 'That thay cho the average rent. Hai vế cùng so sánh tiền thuê trung bình trong một năm.'],
      ['In May, sales in the north were twice those in the south.', 'Those thay cho sales. Nếu miền Nam bán được 300 sản phẩm thì miền Bắc bán được 600 sản phẩm cùng loại.'],
    ],
    mistake: 'The population of City A was larger than City B.',
    fix: 'The population of City A was larger than that of City B.',
    note: 'Cần so dân số với dân số. Có thể kiểm tra bằng cách đọc đầy đủ vế sau là the population of City B.',
  },
  A03: {
    rule: 'Khi mô tả quy trình lặp lại, thường dùng hiện tại đơn. Nếu vật liệu là trọng tâm, dùng is hoặc are + quá khứ phân từ cho bước có tác nhân tác động lên nó. Dùng chủ động cho biến đổi tự diễn ra như cool hoặc melt. Chọn first, then, once và finally theo thứ tự thực tế.',
    pair: [
      ['First, the beans are washed. They are then spread out to dry.', 'Hạt được rửa rồi được trải ra. Hai động từ bị động giữ cùng chủ đề và không cần nêu người thực hiện.'],
      ['Once the beans are dry, they are roasted. They then cool in trays.', 'Once nêu điều kiện để chuyển bước. Are roasted diễn tả tác động của người rang, còn cool mô tả hạt nguội dần.'],
    ],
    mistake: 'Between 2010 and 2015, the warehouse is converted into a library.',
    fix: 'Between 2010 and 2015, the warehouse was converted into a library.',
    note: 'Đây là thay đổi trên một giai đoạn đã khép lại. Giữ dạng bị động nhưng chuyển is thành was để khớp với mốc quá khứ.',
  },
  A04: {
    rule: 'Chọn mức khẳng định theo bằng chứng. Dùng may + động từ nguyên mẫu để nêu một khả năng, tend to + động từ nguyên mẫu cho xu hướng có ngoại lệ và be associated with khi chỉ quan sát thấy hai yếu tố đi cùng nhau. Nêu rõ nhóm được khảo sát để tránh suy rộng.',
    pair: [
      ['In this survey, students who read daily tended to score higher.', 'Tended to mô tả xu hướng trong mẫu khảo sát và vẫn cho phép có người đọc hằng ngày nhưng điểm thấp.'],
      ['The difference may reflect prior knowledge.', 'May giới thiệu một cách giải thích có thể đúng. Muốn khẳng định nguyên nhân, cần thêm bằng chứng loại trừ các cách giải thích khác.'],
    ],
    mistake: 'The survey proves that reading daily makes every student score higher.',
    fix: 'In this survey, daily reading was associated with higher scores.',
    note: 'Câu đầu đúng về cấu trúc nhưng kết luận vượt quá dữ liệu quan sát. Câu sửa giới hạn phạm vi và bỏ cả khẳng định nhân quả lẫn từ tuyệt đối every.',
  },
  A05: {
    rule: 'Mỗi khi dùng it, they hoặc this, hãy đọc lùi lại và tìm đối tượng mà từ đó thay thế. Nếu có nhiều ứng viên hợp lý, nhắc lại tên đối tượng. Khi muốn tóm tắt cả một ý, dùng this + danh từ như increase, decision hoặc delay để chỉ rõ mối liên hệ.',
    pair: [
      ['Bus fares rose by 15%. This increase affected daily commuters most.', 'This increase gọi tên thay đổi ở câu trước. Chủ đề của câu sau là mức tăng giá vé.'],
      ['The council added a night bus. This decision reduced waiting times.', 'This decision hướng người đọc đến quyết định mở tuyến. Nếu muốn mô tả chiếc xe, có thể bắt đầu bằng The bus.'],
    ],
    mistake: 'The school sent the library a report after it closed.',
    fix: 'After the library closed, the school sent a report to the library staff.',
    note: 'Ở câu đầu, it có thể là trường hoặc thư viện. Câu sửa nêu rõ thư viện đóng cửa. Nếu trường đóng cửa, hãy viết “After the school closed, it sent a report to the library”.',
  },
  A06: {
    rule: 'Khi biên tập, khoanh phần chung đứng trước danh sách rồi đọc thử phần đó với từng mục. Dùng các cụm có cùng chức năng và cùng dạng sau and, or hoặc hai vế both… and. Sau đó kiểm tra xem cụm bổ nghĩa đầu câu có gắn với người hoặc vật thực sự thực hiện hành động hay không.',
    pair: [
      ['The course covers planning a survey, collecting data and writing a report.', 'Cả ba hoạt động đều theo dạng V-ing. Ghép riêng covers với từng mục vẫn thành cụm tự nhiên.'],
      ['The editor checked both the figures and the captions.', 'Hai vế sau both và and đều là cụm danh từ làm tân ngữ của checked.'],
    ],
    mistake: 'After reviewing the draft, several errors were found by the editor.',
    fix: 'After reviewing the draft, the editor found several errors.',
    note: 'Chính biên tập viên đọc bản thảo nên đặt the editor ngay sau dấu phẩy. Đọc riêng phần mở đầu cùng chủ ngữ giúp phát hiện lỗi gắn nhầm này.',
  },
};
