import { describe, expect, it } from 'vitest'
import { isBarcode, mapOffProduct, mapOffSearchHit, mapUsdaFood, mapUsdaResponse, mergeHits, niceName, type FoodHit } from './foodSources'

const hit = (name: string, brand: string | null = null, origin: 'usda' | 'off' = 'usda'): FoodHit => ({
  origin,
  origin_ref: name + (brand ?? ''),
  name,
  brand,
  per100g: { kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: null },
  serving: null,
})

describe('mapUsdaFood', () => {
  it('maps a branded food with a gram serving', () => {
    const h = mapUsdaFood({
      fdcId: 12345,
      description: 'GREEK YOGURT, PLAIN',
      brandOwner: 'ACME FOODS INC',
      servingSize: 170,
      servingSizeUnit: 'g',
      householdServingFullText: '1 container',
      foodNutrients: [
        { nutrientNumber: '208', value: 59 },
        { nutrientNumber: '203', value: 10.2 },
        { nutrientNumber: '205', value: 3.6 },
        { nutrientNumber: '204', value: 0.4 },
        { nutrientNumber: '291', value: 0 },
      ],
    })
    expect(h).toEqual({
      origin: 'usda',
      origin_ref: '12345',
      name: 'Greek Yogurt, Plain',
      brand: 'Acme Foods Inc',
      per100g: { kcal: 59, protein_g: 10.2, carbs_g: 3.6, fat_g: 0.4, fiber_g: 0 },
      serving: { label: '1 container (170 g)', grams: 170 },
    })
  })
  it('falls back to Atwater energy, then kJ, and drops hits with no energy', () => {
    const atwater = mapUsdaFood({ fdcId: 1, description: 'Rice', foodNutrients: [{ nutrientNumber: '957', value: 130 }] })
    expect(atwater?.per100g.kcal).toBe(130)
    const kj = mapUsdaFood({ fdcId: 2, description: 'Rice', foodNutrients: [{ nutrientNumber: '268', value: 418.4 }] })
    expect(kj?.per100g.kcal).toBe(100)
    expect(mapUsdaFood({ fdcId: 3, description: 'Water', foodNutrients: [{ nutrientNumber: '203', value: 0 }] })).toBeNull()
  })
  it('uses the first food portion when there is no serving size, and ignores ml-less units', () => {
    const h = mapUsdaFood({
      fdcId: 4,
      description: 'Egg, whole, raw',
      foodNutrients: [{ nutrientNumber: '208', value: 143 }],
      foodPortions: [{ amount: 1, modifier: 'large', gramWeight: 50 }],
    })
    expect(h?.serving).toEqual({ label: '1 large (50 g)', grams: 50 })
    const oz = mapUsdaFood({
      fdcId: 5, description: 'x', servingSize: 2, servingSizeUnit: 'oz', foodNutrients: [{ nutrientNumber: '208', value: 1 }],
    })
    expect(oz?.serving).toBeNull()
  })
  it('clamps absurd numbers and strips control characters', () => {
    const h = mapUsdaFood({
      fdcId: 6,
      description: 'Odd\u0000 thing',
      foodNutrients: [{ nutrientNumber: '208', value: 99999 }, { nutrientNumber: '203', value: 500 }],
    })
    expect(h?.name).toBe('Odd thing')
    expect(h?.per100g.kcal).toBe(10000)
    expect(h?.per100g.protein_g).toBe(100)
  })
  it('maps a response and skips junk', () => {
    expect(mapUsdaResponse({ foods: [null, { fdcId: 1, description: 'A', foodNutrients: [{ nutrientNumber: '208', value: 1 }] }, { nope: 1 }] })).toHaveLength(1)
    expect(mapUsdaResponse(null)).toEqual([])
  })
})

describe('mapOffProduct', () => {
  it('maps per-100g nutriments, strips the language prefix from brands', () => {
    const h = mapOffProduct({
      code: '8000500082379',
      product_name: 'Nutella',
      brands: ['xx:nutella', 'xx:Ferrero'],
      serving_size: '15 g',
      serving_quantity: 15,
      nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9, fiber_100g: 0 },
    })
    expect(h).toEqual({
      origin: 'off',
      origin_ref: '8000500082379',
      name: 'Nutella',
      brand: 'nutella',
      per100g: { kcal: 539, protein_g: 6.3, carbs_g: 57.5, fat_g: 30.9, fiber_g: 0 },
      serving: { label: '15 g', grams: 15 },
    })
  })
  it('converts kJ when kcal is missing, and handles string brands and missing serving', () => {
    const h = mapOffProduct({ product_name: 'Bar', brands: 'A, B', nutriments: { energy_100g: 1046 } }, '12345678')
    expect(h?.per100g.kcal).toBe(250)
    expect(h?.brand).toBe('A')
    expect(h?.origin_ref).toBe('12345678')
    expect(h?.serving).toBeNull()
  })
  it('returns null without a name or energy', () => {
    expect(mapOffProduct({ code: '12345678', product_name: '', nutriments: { 'energy-kcal_100g': 1 } })).toBeNull()
    expect(mapOffProduct({ code: '12345678', product_name: 'X', nutriments: {} })).toBeNull()
    expect(mapOffProduct({ code: '12345678', product_name: 'X' })).toBeNull()
  })
})

describe('mapOffSearchHit', () => {
  it('keeps a text-search hit without nutrients, with per100g null', () => {
    expect(mapOffSearchHit({ code: '8000500082379', product_name: 'NUTELLA', brands: ['Ferrero'], serving_size: '15 g', serving_quantity: 15 })).toEqual({
      origin: 'off',
      origin_ref: '8000500082379',
      name: 'Nutella',
      brand: 'Ferrero',
      per100g: null,
      serving: { label: '15 g', grams: 15 },
    })
  })
  it('uses nutrients when the hit happens to carry them', () => {
    const h = mapOffSearchHit({ code: '12345678', product_name: 'Bar', nutriments: { 'energy-kcal_100g': 400 } })
    expect(h?.per100g?.kcal).toBe(400)
  })
  it('drops hits without a barcode or a name', () => {
    expect(mapOffSearchHit({ code: 'abc', product_name: 'X' })).toBeNull()
    expect(mapOffSearchHit({ code: '12345678', product_name: '' })).toBeNull()
    expect(mapOffSearchHit(null)).toBeNull()
  })
})

describe('mergeHits', () => {
  it('ranks hits with nutrients ahead of ones needing a lookup within a tier', () => {
    const bare: FoodHit = { ...hit('Banana bar', null, 'off'), per100g: null }
    const merged = mergeHits([hit('Banana cake')], [bare], 'banana')
    expect(merged.map((h) => h.per100g != null)).toEqual([true, false])
  })
  it('puts exact matches first, generic before branded, and dedupes', () => {
    const merged = mergeHits(
      [hit('Banana chips', 'Snacko'), hit('Banana', null), hit('Banana')],
      [hit('Banana bread', 'Bakery', 'off'), hit('Banana', 'Brand', 'off')],
      'banana',
    )
    expect(merged.map((h) => `${h.name}|${h.brand}`)).toEqual([
      'Banana|null',
      'Banana|Brand',
      'Banana chips|Snacko',
      'Banana bread|Bakery',
    ])
  })
  it('caps at 25', () => {
    const many = Array.from({ length: 30 }, (_, i) => hit(`Food ${i}`))
    expect(mergeHits(many, [], 'food')).toHaveLength(25)
  })
})

describe('helpers', () => {
  it('validates barcodes', () => {
    expect(isBarcode('3017620422003')).toBe(true)
    expect(isBarcode('1234567')).toBe(false)
    expect(isBarcode('12345678901234a')).toBe(false)
  })
  it('title-cases only all-caps names', () => {
    expect(niceName('CHICKEN BREAST')).toBe('Chicken Breast')
    expect(niceName('Chicken, breast')).toBe('Chicken, breast')
  })
})
