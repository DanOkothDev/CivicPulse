import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../context/AuthContext';
import { communityService } from '../../services/communityService';
import DepartmentCommunityPage from './DepartmentCommunityPage';

vi.mock('../../context/AuthContext',()=>({useAuth:vi.fn()}));
vi.mock('../../services/communityService',()=>({communityService:{
  getCommunity:vi.fn(),listAnnouncements:vi.fn(),listPublicFeedback:vi.fn(),listPrivateFeedback:vi.fn(),
  joinCommunity:vi.fn(),leaveCommunity:vi.fn(),createPublicFeedback:vi.fn(),createPrivateFeedback:vi.fn(),
  createFeedbackComment:vi.fn(),followPublicFeedback:vi.fn(),unfollowPublicFeedback:vi.fn(),
  respondPublicFeedback:vi.fn(),respondPrivateFeedback:vi.fn(),updateFeedbackStatus:vi.fn(),
  listVerifications:vi.fn(),completeVerification:vi.fn(),addPrivateClarification:vi.fn(),
  createAnnouncement:vi.fn(),updateAnnouncement:vi.fn(),getVerificationResults:vi.fn(),listVerifiers:vi.fn(),
  listCommunityMemberships:vi.fn(),addCommunityMembership:vi.fn(),removeCommunityMembership:vi.fn(),
}}));

const community={id:7,county_id:1,department_id:12,department:'Water Services',is_member:true};
function renderPage(role='resident'){
  useAuth.mockReturnValue({role,user:{id:3,role,county_id:1,department_id:12}});
  return render(<MemoryRouter initialEntries={['/communities/7']}><Routes><Route path="/communities/:communityId" element={<DepartmentCommunityPage/>}/><Route path="/:scope/community/:communityId" element={<DepartmentCommunityPage/>}/></Routes></MemoryRouter>);
}

describe('DepartmentCommunityPage',()=>{
  beforeEach(()=>{
    vi.clearAllMocks(); communityService.getCommunity.mockResolvedValue(community);
    communityService.listAnnouncements.mockResolvedValue({items:[]});
    communityService.listPublicFeedback.mockResolvedValue({items:[{id:11,community_id:7,title:'Road flooding',body:'Water is collecting by the crossing.',category:'complaint',status:'submitted',author_name:'Resident',comments:[],responses:[],is_following:false}]});
    communityService.listPrivateFeedback.mockResolvedValue({items:[{id:22,community_id:7,title:'Private concern',body:'Please contact me.',status:'under_review',author_name:'Resident',responses:[]}]});
    communityService.createPublicFeedback.mockResolvedValue({});communityService.createPrivateFeedback.mockResolvedValue({});
    communityService.createAnnouncement.mockResolvedValue({});communityService.respondPublicFeedback.mockResolvedValue({});
    communityService.updateFeedbackStatus.mockResolvedValue({});communityService.listVerifications.mockResolvedValue({items:[]});
    communityService.getVerificationResults.mockResolvedValue({items:[]});communityService.listVerifiers.mockResolvedValue({items:[]});
  });
  it('renders public discussion and confidential resident tracking separately',async()=>{
    renderPage();
    expect(await screen.findByRole('heading',{name:'Water Services'})).toBeTruthy();
    expect(screen.getByText('Road flooding')).toBeTruthy();expect(screen.getByText('Private concern')).toBeTruthy();
    expect(screen.getByText(/Only you and authorized department personnel/i)).toBeTruthy();
    expect(screen.getByRole('button',{name:'Follow discussion'})).toBeTruthy();
  });
  it('submits resident public and private feedback with the selected department id',async()=>{
    const user=userEvent.setup();renderPage();await screen.findByRole('heading',{name:'Water Services'});
    const titleFields=screen.getAllByLabelText('Title');
    await user.type(titleFields[0],'Tap repair');
    await user.type(screen.getAllByLabelText('Feedback')[0],'The tap is leaking.');
    await user.click(screen.getByRole('button',{name:'Submit public feedback'}));
    await waitFor(()=>expect(communityService.createPublicFeedback).toHaveBeenCalledWith(expect.objectContaining({community_id:7,title:'Tap repair'})));
    const privateTitle=screen.getAllByLabelText('Title')[1];await user.type(privateTitle,'Confidential request');
    await user.type(screen.getByLabelText('Private feedback'),'Please call me.');
    await user.click(screen.getByRole('button',{name:'Submit privately'}));
    await waitFor(()=>expect(communityService.createPrivateFeedback).toHaveBeenCalledWith(expect.objectContaining({community_id:7,title:'Confidential request'})));
  });
  it('lets an authority publish an announcement and respond to public feedback',async()=>{
    const user=userEvent.setup();renderPage('authority');await screen.findByRole('heading',{name:'Water Services'});
    await user.type(screen.getByLabelText('Title'),'Scheduled interruption');
    await user.type(screen.getByLabelText('Announcement'),'Water service will pause on Friday.');
    await user.click(screen.getByRole('button',{name:'Publish announcement'}));
    await waitFor(()=>expect(communityService.createAnnouncement).toHaveBeenCalledWith(7,expect.objectContaining({title:'Scheduled interruption'})));
    await user.type(screen.getByLabelText('Official response for Road flooding'),'A repair is scheduled.');
    await user.click(screen.getByRole('button',{name:'Respond'}));
    await waitFor(()=>expect(communityService.respondPublicFeedback).toHaveBeenCalledWith(11,{body:'A repair is scheduled.'}));
  });
  it('shows assigned verifier work and records a bounded verification outcome',async()=>{
    communityService.listVerifications.mockResolvedValue({items:[{id:31,channel:'public',feedback:{id:11,title:'Road flooding',body:'Evidence'}}]});
    renderPage('verifier');
    expect(await screen.findByText('Assigned verification work')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Verification outcome'),{target:{value:'verified'}});
    await userEvent.setup().click(screen.getByRole('button',{name:'Record outcome'}));
    await waitFor(()=>expect(communityService.completeVerification).toHaveBeenCalledWith(31,{outcome:'verified'}));
  });
});
