import { QueryClient } from '@tanstack/react-query';

export const queryClientInstance = new QueryClient({
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			refetchOnReconnect: false,
			retry: 1,
			staleTime: 5 * 60 * 1000, // 5 min fresh window (zero redundant re-fetching) // 1 minute fresh window (zero redundant re-fetching)
			gcTime: 30 * 60 * 1000, // 30 min cache retention in memory // 10 minutes cache retention in memory
		},
	},
});
