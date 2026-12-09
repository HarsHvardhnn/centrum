import axios from 'axios';
import { API_BASE } from './apiBase';

export const checkIpAccess = async () => {
  try {
    // A plain GET without custom headers or cookies: the browser sends it directly, with no CORS preflight to fail.
    const response = await axios.get(`${API_BASE}/api/ip-restrictions/check-public`, { withCredentials: false, timeout: 15000 });
    console.log('Raw IP check response:', response); // Debug log
    
    // If response itself is the data object
    if (response && typeof response.data.success === 'boolean') {
      if (!response.data.success) {
        throw new Error(response.message || 'Failed to check IP access');
      }
      return response.data;
    }
    
    // If response is already the data object
    if (response && typeof response.isAllowed === 'boolean') {
      return response;
    }

    throw new Error('Invalid response format from IP check');
  } catch (error) {
    console.error('IP check failed:', error);
    throw error;
  }
}; 