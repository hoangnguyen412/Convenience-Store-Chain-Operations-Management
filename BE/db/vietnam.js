// Fictional locations and people. Prices, pack sizes and assortments are simulated.
const stores = [
  [
    'Nguyễn Huệ',
    '68 Nguyễn Huệ, TP.HCM',
    'Nguyễn Hoàng Minh',
    'Đặng Tú Anh',
    'Lý Minh Khang',
    'Nguyễn Mỹ Duyên',
    'Bùi Anh Kiệt',
    'Trần Gia Hân',
  ],
  [
    'Phan Xích Long',
    '125 Phan Xích Long, TP.HCM',
    'Trần Ngọc Anh',
    'Lê Ngọc Trâm',
    'Phan Đăng Khoa',
    'Trương Hữu Phúc',
    'Nguyễn Mai Phương',
    'Võ Bảo Ngọc',
  ],
  [
    'Sư Vạn Hạnh',
    '324 Sư Vạn Hạnh, TP.HCM',
    'Lê Quốc Bảo',
    'Đỗ Hải Yến',
    'Hồ Xuân Huy',
    'Nguyễn Thanh Thảo',
    'Trần Tuấn Kiệt',
    'Mai Như Quỳnh',
  ],
  [
    'Võ Văn Ngân',
    '216 Võ Văn Ngân, TP.HCM',
    'Phạm Thu Hà',
    'Vũ Hồng Nhung',
    'Lâm Minh Quân',
    'Dương Hoài Nam',
    'Tạ Kim Ngân',
    'Huỳnh Khánh Linh',
  ],
  [
    'Nguyễn Thị Thập',
    '458 Nguyễn Thị Thập, TP.HCM',
    'Võ Đức Huy',
    'Ngô Thảo Vy',
    'Châu Thanh Tùng',
    'Đinh Quỳnh Chi',
    'Phạm Hoàng Long',
    'Bùi Hà My',
  ],
].map(([name, address, ...team]) => ({ name: 'CS ' + name, address, team }));

// Index is the cell in the two catalog sheets. Each row defines four varieties.
const families = [
  [
    'Tea',
    'Trà xanh C2',
    'chanh|đào|vải|táo',
    ['455ml', '455ml', '455ml', '355ml'],
    [10000, 11000, 11000, 8500],
  ],
  [
    'Soft Drinks',
    'Coca-Cola',
    'nguyên bản|không đường|nguyên bản|không đường',
    ['320ml', '320ml', '1.5L', '1.5L'],
    [11000, 11000, 22000, 22000],
  ],
  [
    'Soft Drinks',
    'Pepsi',
    'nguyên bản|không calo|chanh không calo|nguyên bản',
    ['320ml', '320ml', '320ml', '1.5L'],
    [11000, 11000, 12000, 21500],
  ],
  ['Soft Drinks', 'Fanta', 'cam|xá xị|nho|soda kem', '320ml', 10500],
  [
    'Soft Drinks',
    '7Up',
    'chanh|chanh không đường|chanh|chanh',
    ['320ml', '320ml', '390ml', '1.5L'],
    [10500, 11000, 10000, 21000],
  ],
  ['Water', 'Nước tinh khiết Aquafina', '|||', ['355ml', '500ml', '1L', '1.5L'], [5500, 7000, 10500, 13000]],
  ['Water', 'Nước khoáng La Vie', '|||', ['350ml', '500ml', '750ml', '1.5L'], [5000, 6500, 9000, 12000]],
  [
    'Sports & Energy',
    'Nước điện giải Pocari Sweat',
    '|||',
    ['350ml', '500ml', '900ml', '1.5L'],
    [13000, 15500, 25000, 36500],
  ],
  [
    'Sports & Energy',
    'Sting',
    'dâu|vàng|dâu|vàng',
    ['320ml', '320ml', '330ml', '330ml'],
    [12000, 12000, 11000, 11000],
  ],
  ['Tea', 'Trà ô long TEA+', 'nguyên bản|chanh|không đường|đào', '455ml', 12000],
  ['Milk', 'Sữa tươi Vinamilk', 'có đường|ít đường|không đường|vị dâu', '180ml', 8500],
  ['Milk', 'Sữa tươi TH true MILK', 'nguyên chất|ít đường|có đường|sô cô la', '180ml', 9500],
  ['Milk', 'Sữa đậu nành Fami', 'nguyên chất|ít đường|canxi|đường đen', '200ml', 6500],
  ['Milk', 'Sữa Dutch Lady', 'có đường|ít đường|vị dâu|sô cô la', '180ml', 8000],
  ['Milk', 'Sữa NutiFood', 'có đường|ít đường|vị dâu|vị ca cao', '180ml', 7500],
  [
    'Instant Food',
    'Mì Hảo Hảo',
    'tôm chua cay|gà vàng|sa tế hành tím|chay rau nấm',
    ['75g', '75g', '75g', '74g'],
    5000,
  ],
  [
    'Instant Food',
    'Mì Omachi',
    'xốt bò hầm|sườn hầm ngũ quả|lẩu tôm chua cay|xốt spaghetti',
    ['81g', '80g', '80g', '90g'],
    10500,
  ],
  [
    'Instant Food',
    'Mì Kokomi',
    'tôm chua cay|bò hầm|tôm chua cay đại|gà cay',
    ['65g', '65g', '90g', '65g'],
    [4000, 4000, 5500, 4000],
  ],
  ['Instant Food', 'Mì ly Modern', 'lẩu Thái tôm|bò hầm|thịt xào|hải sản cay', '65g', 10500],
  ['Instant Food', 'Vifon', 'phở bò|phở gà|bún bò Huế|hủ tiếu Nam Vang', '90g', 18000],
  [
    'Snacks',
    'Khoai tây Lay’s',
    'tự nhiên|tảo biển Nori|thăn bò Texas|kem chua hành',
    ['53g', '50g', '53g', '53g'],
    11500,
  ],
  ['Snacks', 'Snack Oishi', 'tôm cay|bí đỏ|bắp ngọt|mực cay', '40g', 6500],
  ['Snacks', 'Snack Poca', 'xúc xích|bò lúc lắc|mực lăn muối ớt|bắp phô mai', '55g', 11000],
  ['Snacks', 'Bánh cá Orion Marine Boy', 'rong biển|phô mai|tôm nướng|mực nướng', '35g', 8500],
  ['Snacks', 'Khoai tây Swing', 'bít tết|gà nướng|tảo biển|ớt ngọt', '60g', 14000],
  ['Biscuits', 'Bánh Oreo', 'kem vani|kem sô cô la|kem dâu|kem việt quất', '105g', 17500],
  ['Biscuits', 'Bánh quy AFC', 'rau cải|lúa mì|bò bít tết|tảo biển', '172g', 31000],
  ['Biscuits', 'Bánh Cosy', 'bơ sữa|mè giòn|kem dâu|kem sữa', '132g', 20000],
  ['Biscuits', 'Bánh Orion Choco Pie', 'truyền thống|đào|ca cao|matcha', '66g', 14000],
  ['Chocolate', 'KitKat', 'sô cô la sữa|trà xanh|sô cô la đen|sô cô la trắng', '35g', 18000],
  ['Yogurt', 'Sữa chua Vinamilk', 'có đường|không đường|nha đam|dâu', '100g', 7500],
  ['Yogurt', 'Sữa chua TH true YOGURT', 'tự nhiên|việt quất|nha đam|ít đường', '100g', 8500],
  ['Ice Cream', 'Kem que Merino', 'đậu xanh|khoai môn|đậu đỏ|sữa dừa', '60ml', 12000],
  ['Ice Cream', 'Kem Celano', 'sô cô la|hạnh nhân|vani|trà xanh', '85ml', 24000],
  ['Ice Cream', 'Kem Wall’s', 'vani|dâu|sô cô la|bánh quy', '80ml', 18000],
  [
    'Personal Care',
    'Nước rửa tay Lifebuoy',
    'bảo vệ vượt trội|chăm sóc da|thiên nhiên|chanh bạc hà',
    '180g',
    36000,
  ],
  ['Personal Care', 'Kem đánh răng P/S', 'bạc hà|trà xanh|muối|than hoạt tính', '180g', 34000],
  ['Personal Care', 'Sữa tắm Dove', 'dưỡng ẩm|dưa leo|lựu|bơ hạt mỡ', '500g', 119000],
  ['Personal Care', 'Dầu gội Sunsilk', 'mềm mượt|đen óng|hương hoa|phục hồi', '170ml', 59000],
  ['Household', 'Nước rửa chén Sunlight', 'chanh|trà xanh|thiên nhiên|gừng', '750g', 32000],
  [
    'Meals',
    'Cơm CS',
    'gà teriyaki|bò xào tiêu đen|sườn nướng|cá kho tộ',
    '350g',
    [39000, 45000, 42000, 38000],
  ],
  ['Meals', 'Cơm nắm CS', 'cá ngừ mayo|cá hồi|gà cay|rong biển mè', '110g', [16000, 21000, 17000, 13000]],
  ['Bakery', 'Sandwich CS', 'trứng mayo|gà xé|jambon phô mai|cá ngừ', '140g', 24000],
  ['Bakery', 'Bánh mì CS', 'thịt nướng|gà xé|chả lụa|trứng ốp la', '180g', 25000],
  ['Bakery', 'Croissant CS', 'bơ Pháp|hạnh nhân|sô cô la|phô mai', '75g', 21000],
  ['Coffee', 'CS', 'Cà phê sữa đá|Cà phê đen đá|Bạc xỉu|Cà phê muối', '350ml', [20000, 16000, 22000, 25000]],
  ['Tea', 'Trà CS', 'đào cam sả|vải hoa nhài|tắc mật ong|sen vàng', '500ml', 26000],
  ['Juice', 'Nước ép CS', 'cam|ổi hồng|dứa|dưa hấu', '300ml', 28000],
  ['Fresh', 'Salad CS', 'ức gà|cá ngừ|rau củ|trứng luộc', '220g', [36000, 37000, 25000, 29000]],
  ['Fresh', 'Trái cây CS', 'xoài cát|dưa hấu|ổi lê|thanh long', '200g', [22000, 15000, 16000, 18000]],
];
// Selling units are independent inventory SKUs, including factory packs and store combos.
const units = [
  'chai',
  'lon',
  'lon',
  'lon',
  'lon',
  'chai',
  'chai',
  'chai',
  'lon',
  'chai',
  'hộp',
  'hộp',
  'hộp',
  'hộp',
  'hộp',
  'gói',
  'gói',
  'gói',
  'ly',
  'tô',
  'gói',
  'gói',
  'gói',
  'gói',
  'gói',
  'gói',
  'hộp',
  'gói',
  'hộp',
  'thanh',
  'hũ',
  'hũ',
  'que',
  'que',
  'que',
  'chai',
  'tuýp',
  'chai',
  'chai',
  'chai',
  'hộp',
  'phần',
  'phần',
  'ổ',
  'chiếc',
  'ly',
  'ly',
  'chai',
  'hộp',
  'hộp',
];
function catalog(small) {
  const products = [];
  for (const [cell, [category, base, flavors, size, price]] of families.entries()) {
    const fresh = cell >= 40;
    for (const [variant, flavor] of flavors.split('|').entries()) {
      const unitSize = Array.isArray(size) ? size[variant] : size;
      const unitPrice = Array.isArray(price) ? price[variant] : price;
      const bundle = cell < 10 ? 6 : cell < 15 ? 4 : cell < 20 ? 5 : cell < 30 ? 3 : cell < 32 ? 4 : 2;
      for (const quantity of [1, bundle]) {
        const name = [base, flavor].filter(Boolean).join(' ');
        const unit = units[cell] === 'lon' && unitSize !== '320ml' ? 'chai' : units[cell];
        const measure = unitSize.replace(/(ml|g|L)$/, ' $1').replace('.', ',');
        const pack =
          quantity === 1
            ? unit
            : (cell < 15 || cell === 30 || cell === 31 ? 'lốc ' : 'combo ') + quantity + ' ' + unit + ' ×';
        const retail = quantity === 1 ? unitPrice : Math.round((unitPrice * quantity * 0.94) / 500) * 500;
        const margin = (fresh ? 36 : cell < 15 ? 16 : 22) + ((cell + variant) % 6);
        products.push({
          category,
          name: name + ' · ' + pack + ' ' + measure,
          sku: 'SKU-' + String(products.length + 1).padStart(4, '0'),
          price: retail,
          cost: Math.round((retail * (100 - margin)) / 10000) * 100,
          threshold: quantity > 1 ? 2 : fresh ? 3 : cell < 20 ? 12 : 6,
          image_cell: cell,
        });
      }
    }
  }
  return small ? products.slice(0, 20) : products;
}
module.exports = { stores, catalog };
