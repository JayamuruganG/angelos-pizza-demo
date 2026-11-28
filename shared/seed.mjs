export const categories = [
  { id: 'slices', label: 'Pizza by the slice', short: 'By the slice' },
  { id: 'roman', label: '12″ Roman-style pizzas', short: '12″ Roman pizzas' },
  { id: 'pies', label: 'Full pies', short: 'Full pies' },
  { id: 'dips', label: 'Dips', short: 'Dips' },
  { id: 'sides', label: 'Sides', short: 'Sides' },
  { id: 'sweets', label: 'Sweets', short: 'Sweets' },
  { id: 'drinks', label: 'Drinks', short: 'Drinks' },
];

export const statuses = {
  new: 'Order received',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready for collection',
  completed: 'Collected',
  rejected: 'Declined',
};

export const transitions = {
  new: ['accepted', 'rejected'],
  accepted: ['preparing'],
  preparing: ['ready'],
  ready: ['completed'],
  completed: [],
  rejected: [],
};

export const pickupBranch = { id: 'phoenix', name: 'Phoenix Yard Market', address: '39 O’Connell Street, Waterford, X91 CDC7, Ireland', visibleOnline: true, collectionEnabled: true, leadMinutes: 20, hours: {}, terminal: 'DX-PHOENIX-01' };

export const trackingBranches = [
  pickupBranch,
  { id: 'ardkeen', name: 'Ardkeen Shopping Centre', address: 'Dunmore Road, Waterford, X91 HP9W, Ireland', visibleOnline: false, collectionEnabled: true, leadMinutes: 20, hours: {}, terminal: 'DX-ARDKEEN-01' },
];

const pizzaPhoto = (slug) => `angelos-pizza-${slug}-september-2026`;
const pizzaIngredients = {
  margherita: 'Angelo’s sauce, fresh mozzarella and Grana Padano.',
  marinara: 'Angelo’s sauce and extra virgin garlic oil.',
  'marinara-7': 'Angelo’s sauce, extra virgin garlic oil and vegan pesto.',
  'pesto-spud': 'Roasted garlic and herb potatoes, fresh mozzarella and a drizzle of pesto.',
  'ham-cheese': 'Sliced ham, Angelo’s sauce, fresh mozzarella and parsley.',
  'ham-mushroom': 'Sliced ham, mushroom, Angelo’s sauce and fresh mozzarella.',
  pepperoni: 'Angelo’s sauce, pepperoni and fresh mozzarella.',
  'meat-eater': 'Angelo’s sauce, pepperoni, spicy Italian sausage, ham and mozzarella.',
  'good-fella': 'Angelo’s sauce, Italian cupping pepperoni, spicy nduja sausage, fresh mozzarella, burrata, hot honey, basil and Parmesan.',
};

const slices = [
  ['margherita', 'Margherita', 490, 3400, [1, 7]],
  ['marinara', 'Marinara', 450, 3000, [1]],
  ['marinara-7', 'Marinara with Vegan Pesto', 500, 3200, null, 'marinara'],
  ['pepperoni', 'Pepperoni', 590, 3600, [1, 7, 12]],
  ['meat-eater', 'The meat eater', 590, 3900, [1, 7, 12]],
  ['pesto-spud', 'Pesto & Spud', 590, 3400, [1, 7, 8]],
  ['bbq-chicken', 'BB Chicken', 590, 3700, [1, 7, 12]],
  ['ham-cheese', 'Ham & Cheese', 590, 3500, [1, 7, 12]],
];

const roman = [
  ['margherita', 'Margherita', 890, [1, 7]],
  ['marinara', 'Marinara', 690, [1]],
  ['marinara-7', 'Marinara with Vegan Pesto', 790, null, 'marinara-vegan-pesto-12-inch'],
  ['ham-cheese', 'Ham & Cheese', 990, [1, 7, 12]],
  ['meat-eater', 'The Meat Eater', 1190, [1, 7, 12]],
  ['pesto-spud', 'Pesto & Spud', 890, [1, 7, 8]],
  ['ham-mushroom', 'Ham & Mushroom', 990, [1, 7, 12]],
  ['the-celt', 'The celt', 990, [1, 7, 12]],
  ['bbq-chicken', 'BBQ Chicken', 990, [1, 7, 12]],
  ['pepperoni', 'Pepperoni', 990, [1, 7, 12], 'pepperoni'],
];

function product(id, name, category, price, allergens, photo, variants = [], description) {
  return {
    id, name, category, price, allergens, image: photo ? `/images/${photo}.webp` : '/images/wings.png',
    variants, overrides: {}, ...(description ? { description } : {}),
  };
}

const menuProducts = [
  ...['slices', 'pies'].flatMap((category) =>
    slices.map(([id, name, slice, pie, allergens, photo]) => {
      const legacyPie = category === 'pies' && id === 'marinara-7';
      return product(
        `${category}-${id}`, legacyPie ? 'Marinara (1, 7)' : name, category, category === 'slices' ? slice : pie,
        legacyPie ? [1, 7] : allergens, pizzaPhoto(`${photo ?? id}-slice`), [],
        category === 'slices' ? pizzaIngredients[id] : undefined
      );
    })
  ),
  ...roman.map(([id, name, price, allergens, photo]) =>
    product(`roman-${id}`, name, 'roman', price, allergens, pizzaPhoto(photo ?? `${id}-12-inch`), [], pizzaIngredients[id])
  ),
  product('slices-ham-mushroom', 'Ham & Mushroom', 'slices', 590, [1, 7, 12], null, [], pizzaIngredients['ham-mushroom']),
  product('slices-good-fella', 'The Good Fella', 'slices', 650, [1, 7, 12], null, [], pizzaIngredients['good-fella']),
  product('roman-good-fella', 'The Good Fella', 'roman', 1290, [1, 7, 12], null, [], pizzaIngredients['good-fella']),
  ...[
    ['pink-sauce', 'Pink Sauce', 150, [3, 7]],
    ['bbq-sauce', 'BBQ Sauce', 150, null],
    ['garlic', 'Garlic', 150, [3, 7]],
    ['pesto-mayo', 'Pesto Mayo', 200, [3, 7, 8]],
    ['spicy', 'Spicy Sauce', 150, null],
  ].map(([id, name, price, allergens]) => product(`dip-${id}`, name, 'dips', price, allergens, pizzaPhoto(`${id}-dip`))),
  product('garlic-bread', 'Garlic Bread', 'sides', 250, [1, 7], null),
  product('tiramisu', 'Da Costa Family Tiramisù', 'sweets', 590, null, 'Da-costa-family-tiramisu-Angelos-pizza', ['Classic', 'Strawberry', 'Nutella'], 'Classic Italian dessert made in Waterford.'),
  product('cheesecake', 'NY Style Cheesecake', 'sweets', 590, null, 'Cheescake-NY-Style-Angelos-pizza', ['Nutella', 'Chocolate', 'Strawberry', 'Butterscotch']),
  product('water', 'Water', 'drinks', 200, null, null, ['Still', 'Sparkling']),
  product('coca-cola', 'Soft Drinks', 'drinks', 250, null, 'Drinks-coca-cola-Angelos-pizza', ['Coca-Cola', 'Coca-Cola Zero', 'Diet Coke']),
  product('san-pellegrino', 'San Pellegrino', 'drinks', 300, null, 'Drinks-San-Pellegrino-Limonata-and-Aranciata-Angelos-pizza', ['Limonata', 'Aranciata']),
];

export const menuEdition = 'editable-menu-2026-11';
const retainedPizzas = new Set(['slices-bbq-chicken', 'roman-bbq-chicken', 'roman-the-celt']);
export const products = menuProducts.map((item) => {
  if (item.category === 'pies' || retainedPizzas.has(item.id)) return item;
  return { ...item, menuEdition };
});

export const allergenNames = {
  1: 'Cereals containing gluten', 2: 'Crustaceans', 3: 'Eggs', 4: 'Fish', 5: 'Peanuts',
  6: 'Soybeans', 7: 'Milk', 8: 'Nuts', 9: 'Celery', 10: 'Mustard', 11: 'Sesame seeds',
  12: 'Sulphur dioxide/sulphites', 13: 'Lupins', 14: 'Molluscs',
};
