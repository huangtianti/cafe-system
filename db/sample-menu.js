// The made-up menu for demos. Prices are in US cents.

export const sampleOptionGroups = [
  { key: 'size', nameEn: 'Size', nameKm: 'ទំហំ', minChoices: 1, maxChoices: 1, options: [
    { nameEn: 'Regular', nameKm: 'ធម្មតា', extraCents: 0 },
    { nameEn: 'Large', nameKm: 'ធំ', extraCents: 50 },
  ] },
  { key: 'sugar', nameEn: 'Sugar', nameKm: 'កម្រិតស្ករ', minChoices: 1, maxChoices: 1, options: [
    { nameEn: 'Normal sugar', nameKm: 'ផ្អែមធម្មតា', extraCents: 0 },
    { nameEn: 'Less sugar', nameKm: 'ផ្អែមតិច', extraCents: 0 },
    { nameEn: 'No sugar', nameKm: 'មិនដាក់ស្ករ', extraCents: 0 },
  ] },
  { key: 'ice', nameEn: 'Ice', nameKm: 'ទឹកកក', minChoices: 1, maxChoices: 1, options: [
    { nameEn: 'Normal ice', nameKm: 'ទឹកកកធម្មតា', extraCents: 0 },
    { nameEn: 'Less ice', nameKm: 'ទឹកកកតិច', extraCents: 0 },
    { nameEn: 'No ice', nameKm: 'មិនដាក់ទឹកកក', extraCents: 0 },
  ] },
  { key: 'extras', nameEn: 'Add-ons', nameKm: 'បន្ថែម', minChoices: 0, maxChoices: 3, options: [
    { nameEn: 'Extra coffee shot', nameKm: 'ថែមកាហ្វេ', extraCents: 50 },
    { nameEn: 'Tapioca pearls', nameKm: 'គុជ', extraCents: 40 },
    { nameEn: 'Whipped cream', nameKm: 'ក្រែម', extraCents: 40 },
  ] },
];

const iced = ['size', 'sugar', 'ice', 'extras'];
const blended = ['size', 'sugar'];

export const sampleMenu = [
  { nameEn: 'Coffee', nameKm: 'កាហ្វេ', items: [
    { nameEn: 'Iced latte', nameKm: 'ឡាតេទឹកកក', priceCents: 225, photo: 'iced-latte', groups: iced },
    { nameEn: 'Iced coffee with milk', nameKm: 'កាហ្វេទឹកដោះគោទឹកកក', priceCents: 150, photo: 'iced-milk-coffee', groups: iced },
    { nameEn: 'Hot americano', nameKm: 'អាមេរិកាណូក្ដៅ', priceCents: 175, photo: 'americano', groups: ['size', 'sugar'] },
    { nameEn: 'Hot cappuccino', nameKm: 'កាពូឈីណូក្ដៅ', priceCents: 225, photo: 'cappuccino', groups: ['size', 'sugar'] },
  ] },
  { nameEn: 'Tea', nameKm: 'តែ', items: [
    { nameEn: 'Green milk tea', nameKm: 'តែបៃតងទឹកដោះគោ', priceCents: 175, photo: 'green-milk-tea', groups: iced },
    { nameEn: 'Iced lemon tea', nameKm: 'តែក្រូចឆ្មាទឹកកក', priceCents: 150, photo: 'lemon-tea', groups: ['size', 'sugar', 'ice'] },
    { nameEn: 'Hot jasmine tea', nameKm: 'តែម្លិះក្ដៅ', priceCents: 100, photo: 'jasmine-tea', groups: [] },
  ] },
  { nameEn: 'Smoothies and soda', nameKm: 'ទឹកក្រឡុក និងសូដា', items: [
    { nameEn: 'Mango smoothie', nameKm: 'ទឹកស្វាយក្រឡុក', priceCents: 250, photo: 'mango-smoothie', groups: blended },
    { nameEn: 'Avocado smoothie', nameKm: 'ទឹកប័រក្រឡុក', priceCents: 250, photo: 'avocado-smoothie', groups: blended },
    { nameEn: 'Passion fruit soda', nameKm: 'សូដាផាសិន', priceCents: 175, photo: 'passion-soda', groups: ['size', 'sugar', 'ice'] },
  ] },
  { nameEn: 'Snacks', nameKm: 'អាហារសម្រន់', items: [
    { nameEn: 'Croissant', nameKm: 'នំក្រូសង់', priceCents: 175, photo: 'croissant', groups: [] },
    { nameEn: 'Banana cake', nameKm: 'នំខេកចេក', priceCents: 150, photo: 'banana-cake', groups: [], isSoldOut: true },
  ] },
];

export const sampleTables = ['1', '2', '3', '4', '5', '6'];
