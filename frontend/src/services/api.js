const BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');

async function request(endpoint, options = {}) {
  const { public: isPublic = false, ...requestOptions } = options;
  const headers = new Headers(requestOptions.headers);
  const token = localStorage.getItem('civicpulse_token');

  if (!isPublic && token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (!(requestOptions.body instanceof FormData) && requestOptions.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response;
  try {
    response = await fetch(`${BASE_URL}${endpoint}`, { ...requestOptions, headers });
  } catch (cause) {
    const error = new Error(
      'Unable to connect to CivicPulse right now. Please try again shortly.'
    );
    error.code = 'backend_offline';
    error.cause = cause;
    throw error;
  }

  if (response.status === 204) return null;

  let data;
  try {
    data = await response.json();
  } catch (cause) {
    if (response.ok) {
      const error = new Error('We could not load this information right now. Please try again.');
      error.status = response.status;
      error.cause = cause;
      throw error;
    }
    data = null;
  }

  if (!response.ok) {
    const error = new Error(data?.error?.message || 'Something went wrong. Please try again.');
    error.status = response.status;
    error.code = data?.error?.code || 'server_error';
    error.details = data?.error?.details || {};
    throw error;
  }

  return data;
}

async function requestBlob(endpoint, options = {}) {
  const headers = new Headers(options.headers);
  const token = localStorage.getItem('civicpulse_token');
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response;
  try {
    response = await fetch(`${BASE_URL}${endpoint}`, { ...options, headers });
  } catch (cause) {
    const error = new Error(
      'Unable to connect to CivicPulse right now. Please try again shortly.'
    );
    error.code = 'backend_offline';
    error.cause = cause;
    throw error;
  }

  if (!response.ok) {
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    const error = new Error(data?.error?.message || 'Something went wrong. Please try again.');
    error.status = response.status;
    error.code = data?.error?.code || 'server_error';
    error.details = data?.error?.details || {};
    throw error;
  }

  return response.blob();
}

function queryString(params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.append(key, String(value));
    }
  });
  const value = query.toString();
  return value ? `?${value}` : '';
}

export const api = {
  civicai: {
    chat(messages) {
      return request('/civicai/chat', {
        method: 'POST',
        body: JSON.stringify({ messages }),
      });
    },
  },
  auth: {
    verifyEmail(token) {
      return request('/auth/verify-email', {
        method: 'POST', public: true, body: JSON.stringify({ token }),
      });
    },
    resendVerification(email) {
      return request('/auth/resend-verification', {
        method: 'POST', public: true, body: JSON.stringify({ email }),
      });
    },
    forgotPassword(email) {
      return request('/auth/forgot-password', {
        method: 'POST', public: true, body: JSON.stringify({ email }),
      });
    },

    resetPassword(token, new_password) {
      return request('/auth/reset-password', {
        method: 'POST', public: true, body: JSON.stringify({ token, new_password }),
      });
    },

    async login(email, password) {
      const response = await request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (response?.token) {
        localStorage.setItem('civicpulse_token', response.token);
      }
      return response;
    },

    async register(data) {
      const response = await request('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      if (response?.token) {
        localStorage.setItem('civicpulse_token', response.token);
      }
      return response;
    },
    activateInvitation(data) {
      return request('/auth/activate-invitation', { method: 'POST', public: true, body: JSON.stringify(data) });
    },

    getCurrentUser() {
      return request('/auth/me');
    },

    changePassword(new_password) {
      return request('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ new_password }),
      });
    },

    logout() {
      localStorage.removeItem('civicpulse_token');
      localStorage.removeItem('civicpulse_current_user');
    },
  },

  reference: {
    getCategories() {
      return request('/categories');
    },

    getAreas() {
      return request('/areas');
    },

    getCounties() {
      return request('/counties');
    },

    getDepartments(countyId) {
      return request(`/counties/${countyId}/departments`);
    },

    createDepartment(countyId, data) {
      return request(`/counties/${countyId}/departments`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    updateDepartment(id, data) {
      return request(`/departments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    },

    deleteDepartment(id) {
      return request(`/departments/${id}`, { method: 'DELETE' });
    },
  },

  users: {
    deleteAccount(current_password, confirmation) {
      return request('/users/me/account', {
        method: 'DELETE',
        body: JSON.stringify({ current_password, confirmation }),
      });
    },
    updateProfile(patch) {
      return request('/users/me/profile', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },

    getPreferences() {
      return request('/users/me/preferences');
    },

    updatePreferences(patch) {
      return request('/users/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },
  },

  reports: {
    list(params = {}) {
      return request(`/reports${queryString(params)}`);
    },

    get(id) {
      return request(`/reports/${id}`);
    },

    create(formData, options = {}) {
      return request('/reports', {
        method: 'POST',
        body: formData,
        headers: options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : undefined,
      });
    },

    classify(photo) {
      const formData = new FormData();
      formData.append('photo', photo);
      return request('/reports/classify', {
        method: 'POST',
        body: formData,
      });
    },

    submitClassificationFeedback(id, feedback) {
      return request(`/reports/${id}/classification-feedback`, {
        method: 'POST',
        body: JSON.stringify(feedback),
      });
    },

    updateStatus(id, { status, note }) {
      return request(`/reports/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      });
    },

    assign(id, { assignee_id, due_date }) {
      return request(`/reports/${id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ assignee_id, due_date }),
      });
    },

    updateArea(id, areaId) {
      return request(`/reports/${id}/area`, {
        method: 'PATCH',
        body: JSON.stringify({ area_id: areaId }),
      });
    },

    follow(id) {
      return request(`/reports/${id}/follow`, { method: 'POST' });
    },

    unfollow(id) {
      return request(`/reports/${id}/follow`, { method: 'DELETE' });
    },

    async toggleFollow(id, currentFollowing) {
      if (currentFollowing) {
        await this.unfollow(id);
        return false;
      }
      await this.follow(id);
      return true;
    },

    getHistory(id) {
      return request(`/reports/${id}/history`);
    },

    async getDuplicates(id) {
      const suggestions = await request(`/reports/${id}/duplicates`);
      return Promise.all(
        suggestions.map(async (suggestion) => {
          if (suggestion.report) return suggestion;
          const report = await request(`/reports/${suggestion.report_id}`);
          return { ...suggestion, report };
        })
      );
    },

    merge(childId, parentId) {
      return request(`/reports/${childId}/merge`, {
        method: 'POST',
        body: JSON.stringify({ parent_id: Number(parentId) }),
      });
    },

    unmerge(childId) {
      return request(`/reports/${childId}/unmerge`, { method: 'POST' });
    },
  },

  captures: {
    listDrafts() {
      return request('/captures/drafts');
    },

    getPhoto(captureId) {
      return requestBlob(`/captures/${encodeURIComponent(captureId)}/photo`);
    },

    getDraft(id) {
      return request(`/captures/drafts/${id}`);
    },

    submitDraft(id, data) {
      return request(`/reports/drafts/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
  },

  prioritization: {
    list(params = {}) {
      return request(`/prioritization/reports${queryString(params)}`);
    },
  },

  community: {
    listCommunities() { return request('/community/communities'); },
    getCommunity(id) { return request(`/community/communities/${id}`); },
    joinCommunity(id) { return request(`/community/communities/${id}/membership`, { method: 'POST' }); },
    leaveCommunity(id) { return request(`/community/communities/${id}/membership`, { method: 'DELETE' }); },
    listPublicFeedback(params = {}) { return request(`/community/public-feedback${queryString(params)}`); },
    getPublicFeedback(id) { return request(`/community/public-feedback/${id}`); },
    followPublicFeedback(id) { return request(`/community/public-feedback/${id}/follow`, { method: 'POST' }); },
    unfollowPublicFeedback(id) { return request(`/community/public-feedback/${id}/follow`, { method: 'DELETE' }); },
    createPublicFeedback(data) { return request('/community/public-feedback', { method: 'POST', body: JSON.stringify(data) }); },
    listFeedbackComments(id) { return request(`/community/public-feedback/${id}/comments`); },
    createFeedbackComment(id, data) { return request(`/community/public-feedback/${id}/comments`, { method: 'POST', body: JSON.stringify(data) }); },
    respondPublicFeedback(id, data) { return request(`/community/public-feedback/${id}/responses`, { method: 'POST', body: JSON.stringify(data) }); },
    listPrivateFeedback() { return request('/community/private-feedback'); },
    getPrivateFeedback(id) { return request(`/community/private-feedback/${id}`); },
    createPrivateFeedback(data) { return request('/community/private-feedback', { method: 'POST', body: JSON.stringify(data) }); },
    addPrivateClarification(id, data) { return request(`/community/private-feedback/${id}/clarification`, { method: 'POST', body: JSON.stringify(data) }); },
    respondPrivateFeedback(id, data) { return request(`/community/private-feedback/${id}/responses`, { method: 'POST', body: JSON.stringify(data) }); },
    updateFeedbackStatus(channel, id, data) { return request(`/community/${channel}-feedback/${id}/status`, { method: 'PATCH', body: JSON.stringify(data) }); },
    assignVerifier(channel, id, data) { return request(`/community/${channel}-feedback/${id}/verification`, { method: 'POST', body: JSON.stringify(data) }); },
    listVerifiers(params = {}) { return request(`/community/verifiers${queryString(params)}`); },
    getVerificationResults(channel, id) { return request(`/community/${channel}-feedback/${id}/verification-results`); },
    listVerifiers(params = {}) { return request(`/community/verifiers${queryString(params)}`); },
    getVerificationResults(channel, id) { return request(`/community/${channel}-feedback/${id}/verification-results`); },
    listVerifications() { return request('/community/verifications'); },
    completeVerification(id, data) { return request(`/community/verifications/${id}`, { method: 'POST', body: JSON.stringify(data) }); },
    listAnnouncements(id) { return request(`/community/communities/${id}/announcements`); },
    createAnnouncement(id, data) { return request(`/community/communities/${id}/announcements`, { method: 'POST', body: JSON.stringify(data) }); },
    updateAnnouncement(id, data) { return request(`/community/announcements/${id}`, { method: 'PATCH', body: JSON.stringify(data) }); },
    provisionCommunities(data = {}) { return request('/community/admin/provision', { method: 'POST', body: JSON.stringify(data) }); },
    listCommunityAudit() { return request('/community/admin/audit'); },
    listModerationAudit() { return request('/community/admin/moderation'); },
    moderatePublicFeedback(id, data) { return request(`/community/admin/public-feedback/${id}/moderation`, { method: 'POST', body: JSON.stringify(data) }); },
    moderateFeedbackComment(id, data) { return request(`/community/admin/comments/${id}/moderation`, { method: 'POST', body: JSON.stringify(data) }); },
    listCommunityMemberships(id) { return request(`/community/admin/communities/${id}/memberships`); },
    addCommunityMembership(id, data) { return request(`/community/admin/communities/${id}/memberships`, { method: 'POST', body: JSON.stringify(data) }); },
    removeCommunityMembership(id, userId) { return request(`/community/admin/communities/${id}/memberships/${userId}`, { method: 'DELETE' }); },
    inviteAccount(data) { return request('/users/invitations', { method: 'POST', body: JSON.stringify(data) }); },
    listGroups(params = {}) {
      return request(`/community/groups${queryString(params)}`);
    },

    getGroup(groupId) {
      return request(`/community/groups/${groupId}`);
    },

    createGroup(data) {
      return request('/community/groups', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    joinGroup(groupId) {
      return request(`/community/groups/${groupId}/join`, { method: 'POST' });
    },

    leaveGroup(groupId) {
      return request(`/community/groups/${groupId}/membership`, { method: 'DELETE' });
    },

    listGroupPublications(groupId, params = {}) {
      return request(`/community/groups/${groupId}/publications${queryString(params)}`);
    },

    createGroupPublication(groupId, data) {
      return request(`/community/groups/${groupId}/publications`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    getPublication(publicationId) {
      return request(`/community/publications/${publicationId}`);
    },

    deletePublication(publicationId) {
      return request(`/community/publications/${publicationId}`, { method: 'DELETE' });
    },

    listComments(publicationId, params = {}) {
      return request(`/community/publications/${publicationId}/comments${queryString(params)}`);
    },

    createComment(publicationId, data) {
      return request(`/community/publications/${publicationId}/comments`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    deleteComment(commentId) {
      return request(`/community/comments/${commentId}`, { method: 'DELETE' });
    },
  },

  notifications: {
    list(params = {}) {
      return request(`/notifications${queryString(params)}`);
    },

    getUnreadCount() {
      return request('/notifications/unread-count');
    },

    markRead(id) {
      return request(`/notifications/${id}/read`, { method: 'POST' });
    },

    markAllRead() {
      return request('/notifications/read-all', { method: 'POST' });
    },
  },

  analytics: {
    getQuarterlyDigests() {
      return request('/analytics/quarterly-digests');
    },

    sendQuarterlyDigests() {
      return request('/analytics/quarterly-digests/send', { method: 'POST' });
    },

    getLeaderboard(period = 'all_time') {
      return request(`/leaderboard${queryString({ period })}`);
    },

    getPublic() {
      return request('/analytics/public');
    },

    getSummary(areaId) {
      return request(`/analytics/summary${queryString({ area_id: areaId })}`);
    },

    getHotspots() {
      return request('/analytics/hotspots');
    },

    recomputeHotspots(params = {}) {
      return request('/analytics/hotspots/recompute', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    getTrends(days = 30) {
      return request(`/analytics/trends${queryString({ days })}`);
    },

    getWorkflowTiming() {
      return request('/analytics/workflow-timing');
    },

    getCategories(areaId) {
      return request(`/analytics/categories${queryString({ area_id: areaId })}`);
    },

    getStatuses(areaId) {
      return request(`/analytics/statuses${queryString({ area_id: areaId })}`);
    },
  },

  admin: {
    deactivateAccount(id) { return request(`/users/${id}/account`, { method: 'DELETE' }); },
    createStaffUser(data) {
      return request('/users/staff', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    revokeStaffUser(id) {
      return request(`/users/${id}/staff`, { method: 'DELETE' });
    },

    retryStaffEmail(id) {
      return request(`/users/${id}/staff-email/retry`, { method: 'POST' });
    },

    listUsers(params = {}) {
      return request(`/users${queryString(params)}`);
    },

    classificationFeedback: {
      list(status = 'pending') {
        return request(`/classification-feedback${queryString({ status })}`);
      },

      review(id, review_status) {
        return request(`/classification-feedback/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ review_status }),
        });
      },
    },

    updateUserRole(id, role, county_id) {
      return request(`/users/${id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role, county_id }),
      });
    },

    updateUserDepartment(id, department_id) {
      return request(`/users/${id}/department`, {
        method: 'PATCH',
        body: JSON.stringify({ department_id }),
      });
    },

    addCategory(data) {
      return request('/categories', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },

    addArea(data) {
      return request('/areas', {
        method: 'POST',
        body: JSON.stringify({ name: data.name }),
      });
    },
  },

  health: {
    check() {
      return request('/health');
    },
  },
};
