import { createContext, useContext } from 'react'
import { fetchMeals } from '../lib/meals'
import {
  copyMeals,
  deleteSavedFood,
  fetchRecentItems,
  listSavedFoods,
  lookupBarcode,
  saveFood,
  searchFoods,
  setPinned,
  touchSavedFood,
} from '../lib/foods'

/** Everything the add-food screens ask of the network, so the design preview can swap it for demo data. */
export type FoodApi = {
  searchFoods: typeof searchFoods
  lookupBarcode: typeof lookupBarcode
  listSavedFoods: typeof listSavedFoods
  saveFood: typeof saveFood
  setPinned: typeof setPinned
  deleteSavedFood: typeof deleteSavedFood
  touchSavedFood: typeof touchSavedFood
  fetchRecentItems: typeof fetchRecentItems
  copyMeals: typeof copyMeals
  /** One day's meals (the Food page asks for yesterday's when it's outside the week it already holds) */
  fetchMealsOn: (userId: string, date: string) => ReturnType<typeof fetchMeals>
  /** The camera stream for the Scan tab */
  openCamera: () => Promise<MediaStream>
}

export const realFoodApi: FoodApi = {
  searchFoods,
  lookupBarcode,
  listSavedFoods,
  saveFood,
  setPinned,
  deleteSavedFood,
  touchSavedFood,
  fetchRecentItems,
  copyMeals,
  fetchMealsOn: (userId, date) => fetchMeals(userId, date, date),
  openCamera: () => navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }),
}

export const FoodApiContext = createContext<FoodApi>(realFoodApi)
export const useFoodApi = () => useContext(FoodApiContext)
