const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const sampleProducts = [
  {
    name: 'Court Classic',
    description:
      'An easygoing silhouette, thoughtfully finished. A comfortable everyday sneaker with a cushioned footbed and versatile low-profile shape.',
    price: 95.0,
    category: 'Lifestyle',
    imageUrl: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?w=800&q=80',
    stockQuantity: 20,
  },
  {
    name: 'Everyday Runner',
    description:
      'Built for the long haul. Lightweight upper, responsive cushioning, and a clean design that goes from run to street.',
    price: 120.0,
    category: 'Running',
    imageUrl: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&q=80',
    stockQuantity: 15,
  },
  {
    name: 'Pace 01',
    description:
      'Speed meets style. A performance runner with a snappy fit and a look that holds up wherever you wear it.',
    price: 145.0,
    category: 'Running',
    imageUrl: 'https://images.unsplash.com/photo-1606107557195-0e29a4b5b4aa?w=800&q=80',
    stockQuantity: 10,
  },
  {
    name: 'Court Bloom',
    description:
      'A fresh take on the low-top classic. Soft materials, a slim profile, and a colourway made for everyday wear.',
    price: 95.0,
    category: 'Lifestyle',
    imageUrl: 'https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=800&q=80',
    stockQuantity: 18,
  },
  {
    name: 'City Low',
    description:
      'The city shoe re-imagined. Clean lines, durable build, and an easy silhouette that fits into any day.',
    price: 110.0,
    category: 'Sneakers',
    imageUrl: 'https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?w=800&q=80',
    stockQuantity: 25,
  },
  {
    name: 'Terrace Suede',
    description:
      'Premium suede upper meets a cupsole finish. Understated, comfortable, and built to last the season.',
    price: 105.0,
    category: 'Lifestyle',
    imageUrl: 'https://images.unsplash.com/photo-1560769629-975ec94e6a86?w=800&q=80',
    stockQuantity: 12,
  },
  {
    name: 'Metro Canvas',
    description:
      'Breathable organic canvas with a vulcanized rubber sole for effortless daily wear.',
    price: 85.0,
    category: 'Sneakers',
    imageUrl: 'https://images.unsplash.com/photo-1460353581641-37baddab0fa2?w=800&q=80',
    stockQuantity: 30,
  },
  {
    name: 'Stride Pro',
    description:
      'Engineered mesh upper with dual-density foam midsole designed for daily tempo training.',
    price: 155.0,
    category: 'Running',
    imageUrl: 'https://images.unsplash.com/photo-1539185441755-769473a23570?w=800&q=80',
    stockQuantity: 8,
  },
];

async function seed() {
  const existingCount = await prisma.product.count();

  if (existingCount > 0) {
    console.log(`Database already has ${existingCount} products. Skipping seed.`);
    return;
  }

  await prisma.product.createMany({
    data: sampleProducts,
  });

  console.log(`Seeded ${sampleProducts.length} sample products.`);
}

if (require.main === module) {
  seed()
    .catch((error) => {
      console.error('Error seeding database:', error);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

module.exports = { seed, sampleProducts };
