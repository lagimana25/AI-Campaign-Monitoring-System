import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export function useMetaOptions() {
  return useQuery({
    queryKey: ['meta', 'options'],
    queryFn: api.metaOptions,
    staleTime: 60_000,
  });
}
