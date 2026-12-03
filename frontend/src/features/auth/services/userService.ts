import axios from 'axios';

export interface UserProfile {
  id: number;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  message: string;
  user: UserProfile;
  token: string;
}

export const userApi = axios.create({
  baseURL: import.meta.env['VITE_USER_API_URL'] || 'http://localhost:5004/api/users',
  timeout: 10000,
});

function extractErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const apiError = err.response?.data?.error;
    if (typeof apiError === 'string' && apiError.trim()) {
      return apiError;
    }
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  try {
    const { data } = await userApi.post<AuthResponse>('/register', input);
    return data;
  } catch (err) {
    throw new Error(extractErrorMessage(err, 'Could not register account.'));
  }
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  try {
    const { data } = await userApi.post<AuthResponse>('/login', input);
    return data;
  } catch (err) {
    throw new Error(extractErrorMessage(err, 'Could not sign in.'));
  }
}

export async function fetchProfile(token: string): Promise<UserProfile> {
  try {
    const { data } = await userApi.get<{ user: UserProfile }>('/profile', {
      headers: { Authorization: `Bearer ${token}` },
    });
    return data.user;
  } catch (err) {
    throw new Error(extractErrorMessage(err, 'Could not load profile.'));
  }
}
