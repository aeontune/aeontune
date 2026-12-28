export async function accountRequest(path: string, init?: RequestInit) {
  const response = await fetch(__API_URL__ + path, {
    ...init,
    credentials: init?.credentials ?? 'include',
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Account request failed');
  return response;
}
