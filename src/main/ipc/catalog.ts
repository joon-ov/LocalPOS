import { dialog } from 'electron'
import { AppError } from '../../shared/errors'
import {
  categoriesListInputSchema,
  categoryCreateInputSchema,
  categorySetActiveInputSchema,
  categoryUpdateInputSchema,
  imagePickInputSchema,
  productCreateInputSchema,
  productIdInputSchema,
  productSetActiveInputSchema,
  productUpdateInputSchema,
  productsListInputSchema,
} from '../../shared/schemas'
import type {
  CategoriesListInput,
  CategoryCreateInput,
  CategorySetActiveInput,
  CategoryUpdateInput,
  ImagePickInput,
  ProductCreateInput,
  ProductIdInput,
  ProductSetActiveInput,
  ProductUpdateInput,
  ProductsListInput,
} from '../../shared/schemas'
import type { Category, ImagePickResult, OkResult, Product, Session } from '../../shared/types'
import { actorFromSession } from '../services/actor'
import type { Actor } from '../services/actor'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

const MANAGER_PLUS = ['ADMIN', 'MANAGER'] as const

function actor(session: Session | null): Actor {
  if (!session) throw new AppError('AUTH_REQUIRED', 'Please sign in again.')
  return actorFromSession(session)
}

/**
 * Resolves the image source. E2E cannot drive a native dialog, so a
 * test-only environment variable substitutes a local fixture path. It is read
 * only in main and is never exposed to the renderer.
 */
async function chooseImageFile(): Promise<string | null> {
  const fixture = process.env.POS_E2E_IMAGE_PATH
  if (fixture && fixture.trim() !== '') return fixture

  const result = await dialog.showOpenDialog({
    title: 'Choose a product image',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  })
  if (result.canceled) return null
  return result.filePaths[0] ?? null
}

/** Catalog channels (architecture §4.2). */
export function registerCatalogIpc(context: IpcContext): void {
  registerHandler<CategoriesListInput, Category[]>(
    'categories.list',
    context,
    (input, ctx) => ctx.categories.list(input),
    { schema: categoriesListInputSchema },
  )

  registerHandler<CategoryCreateInput, Category>(
    'categories.create',
    context,
    (input, ctx, session) => ctx.categories.create(input, actor(session)),
    { schema: categoryCreateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<CategoryUpdateInput, Category>(
    'categories.update',
    context,
    (input, ctx, session) => ctx.categories.update(input, actor(session)),
    { schema: categoryUpdateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<CategorySetActiveInput, Category>(
    'categories.setActive',
    context,
    (input, ctx, session) => ctx.categories.setActive(input, actor(session)),
    { schema: categorySetActiveInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<ProductsListInput, Product[]>(
    'products.list',
    context,
    (input, ctx) => ctx.products.list(input ?? {}),
    { schema: productsListInputSchema },
  )

  registerHandler<ProductIdInput, Product>(
    'products.get',
    context,
    (input, ctx) => ctx.products.get(input),
    { schema: productIdInputSchema },
  )

  registerHandler<ProductCreateInput, Product>(
    'products.create',
    context,
    (input, ctx, session) => ctx.products.create(input, actor(session)),
    { schema: productCreateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<ProductUpdateInput, Product>(
    'products.update',
    context,
    (input, ctx, session) => ctx.products.update(input, actor(session)),
    { schema: productUpdateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<ProductSetActiveInput, Product>(
    'products.setActive',
    context,
    (input, ctx, session) => ctx.products.setActive(input, actor(session)),
    { schema: productSetActiveInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<ProductIdInput, OkResult>(
    'products.delete',
    context,
    (input, ctx, session) => ctx.products.delete(input, actor(session)),
    { schema: productIdInputSchema, roles: ['ADMIN'] },
  )

  registerHandler<ImagePickInput, ImagePickResult>(
    'images.pickAndImport',
    context,
    async (_input, ctx, session) => {
      actor(session)
      const file = await chooseImageFile()
      if (!file) return { cancelled: true }
      const imported = await ctx.images.importFromFile(file)
      return { cancelled: false, ...imported }
    },
    { schema: imagePickInputSchema, roles: MANAGER_PLUS },
  )
}
