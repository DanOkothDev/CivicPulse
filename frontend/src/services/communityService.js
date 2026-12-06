import { api } from './api';

// Keep Community requests on the shared authenticated CivicPulse API client.
export const communityService = api.community;

export const {
  listGroups,
  getGroup,
  createGroup,
  joinGroup,
  leaveGroup,
  listGroupPublications,
  createGroupPublication,
  getPublication,
  deletePublication,
  listComments,
  createComment,
  deleteComment,
} = communityService;

export default communityService;
