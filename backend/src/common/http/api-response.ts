import type { PageMeta } from '../pagination/paginate';

export type ApiResponse<T> = { success: true; message: string; data: T; meta: PageMeta | null };

export type FieldError = { field: string; messages: string[] };

export type ApiErrorResponse = {
  success: false;
  message: string;
  data: null;
  meta: null;
  errors?: FieldError[];
};
