// frontend/src/store/paperStore.ts
import { create } from 'zustand';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/apiClient';
import { useAuthStore } from '@/store/authStore';
import type { Extract, ExtractFormData, PaperResult } from '@/types/paper';

interface PaperState {
  query: string;
  results: PaperResult[];
  isLoading: boolean;
  error: string | null;
  cooldownActive: boolean;
  extractModalOpen: boolean;
  currentPaper: PaperResult | null;
  extractFormData: ExtractFormData;
  saveExtractLoading: boolean;
  saveExtractError: string | null;
  saveExtractSuccess: boolean;
  userExtracts: Extract[];
  loadingExtracts: boolean;
  extractsError: string | null;
  
  // Actions
  setQuery: (query: string) => void;
  search: () => Promise<void>;
  openExtractModal: (paper: PaperResult) => void;
  closeExtractModal: () => void;
  updateExtractFormData: (data: Partial<ExtractFormData>) => void;
  saveExtract: () => Promise<void>;
  fetchUserExtracts: () => Promise<void>;
}

export const usePaperStore = create<PaperState>()((set, get) => ({
  query: '',
  results: [],
  isLoading: false,
  error: null,
  cooldownActive: false,
  extractModalOpen: false,
  currentPaper: null,
  extractFormData: {
    title: '',
    authors: '',
    publication_info: '',
    doi: '',
    link: '',
    pdf_link: '',
    publication_link: '',
    extract: '',
    page_number: '',
    additional_info: ''
  },
  saveExtractLoading: false,
  saveExtractError: null,
  saveExtractSuccess: false,
  userExtracts: [],
  loadingExtracts: false,
  extractsError: null,
  
  setQuery: (query) => set({ query }),
  
  search: async () => {
    const { query, cooldownActive } = get();
    const { isAuthenticated } = useAuthStore.getState();
    
    if (cooldownActive) {
      return;
    }
    
    if (!query.trim()) {
      set({ error: 'Please enter a search query' });
      return;
    }
    
    if (!isAuthenticated) {
      set({ error: 'You must be logged in to search' });
      return;
    }
    
    set({ isLoading: true, error: null });
    
    try {
      set({ results: await api.search(query), isLoading: false });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        set({ 
          isLoading: false, 
          cooldownActive: true,
          error: 'Please wait a moment before searching again.'
        });
        
        // reset cooldown after 5 seconds
        setTimeout(() => {
          set({ cooldownActive: false });
        }, 5000);
        
        return;
      }
      
      set({ 
        isLoading: false, 
        error: err instanceof Error ? err.message : 'An error occurred',
        results: []
      });
    }
  },
  
  openExtractModal: (paper) => {
    set({ 
      extractModalOpen: true,
      // a copy, so that saveExtract can tell this opening of the modal from any other
      currentPaper: { ...paper },
      extractFormData: {
        title: paper.title,
        authors: paper.authors,
        publication_info: paper.publication_info,
        doi: paper.doi || '',
        link: paper.link,
        pdf_link: paper.pdf_link || '',
        publication_link: paper.link,
        extract: '',
        page_number: '',
        additional_info: ''
      },
      saveExtractLoading: false,
      saveExtractSuccess: false,
      saveExtractError: null
    });
  },
  
  closeExtractModal: () => set({ 
    extractModalOpen: false, 
    currentPaper: null,
    saveExtractSuccess: false,
    saveExtractError: null
  }),
  
  updateExtractFormData: (data) => set({ 
    extractFormData: { ...get().extractFormData, ...data } 
  }),
  
  saveExtract: async () => {
    const { extractFormData, currentPaper } = get();
    const { isAuthenticated } = useAuthStore.getState();
    
    if (!isAuthenticated) {
      set({ saveExtractError: 'You must be logged in to save extracts' });
      return;
    }
    
    if (!extractFormData.extract.trim()) {
      set({ saveExtractError: 'Extract content is required' });
      return;
    }
    
    set({ saveExtractLoading: true, saveExtractError: null, saveExtractSuccess: false });
    
    // the modal may be closed, or opened for another paper, while the save runs
    const isSameModal = () => get().currentPaper === currentPaper;
    
    try {
      await api.saveExtract(extractFormData);
      
      if (!isSameModal()) return;
      
      set({ 
        saveExtractLoading: false,
        saveExtractSuccess: true,
        saveExtractError: null
      });
      
      // Close modal after a delay
      setTimeout(() => {
        if (isSameModal()) get().closeExtractModal();
      }, 2000);
      
    } catch (err) {
      if (!isSameModal()) return;
      
      set({ 
        saveExtractLoading: false,
        saveExtractSuccess: false,
        saveExtractError: err instanceof Error ? err.message : 'Failed to save extract'
      });
    }
  },
  
  fetchUserExtracts: async () => {
    if (get().loadingExtracts) return;
    
    set({ loadingExtracts: true, extractsError: null });
    
    try {
      set({ userExtracts: await api.getExtracts(), loadingExtracts: false });
    } catch (err) {
      set({
        loadingExtracts: false,
        extractsError: err instanceof Error ? err.message : 'Failed to fetch extracts'
      });
    }
  }
}));
