export interface PaperResult {
  title: string;
  authors: string;
  publication_info: string;
  link: string;
  doi: string | null;
  pdf_link: string | null;
  snippet: string | null;
  cited_by: number;
  cited_by_link: string;
}

export interface ExtractFormData {
  title: string;
  authors: string;
  publication_info: string;
  doi?: string;
  link: string;
  pdf_link?: string;
  publication_link?: string;
  extract: string;
  page_number: string;
  additional_info: string;
}

export interface Extract {
  id: number;
  title: string;
  authors: string;
  publication_info: string;
  doi: string | null;
  link: string;
  pdf_link: string;
  publication_link: string;
  extract: string;
  page_number: string;
  additional_info: string;
  created_at: string;
}
