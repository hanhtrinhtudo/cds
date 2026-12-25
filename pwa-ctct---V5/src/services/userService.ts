import { apiClient } from "./apiClient";
import { User, Unit } from "../types";
import { normalizeUserRole, roleFromPayload } from "../utils/roleCatalog";

const normalizeUser = (user: User): User => user ? { ...user, role: roleFromPayload(user) } : user;
const normalizeUserResult = <T extends { user: User }>(result: T): T =>
  result?.user ? { ...result, user: normalizeUser(result.user) } : result;

export const userService = {
  async createUser(data: {
    fullName: string;
    email: string;
    phone?: string;
    temporaryPassword: string;
    role: string;
    unitId: string;
    accountStatus?: string;
  }): Promise<User> {
    return normalizeUser(await apiClient.post<User>("/api/users", { ...data, role: normalizeUserRole(data.role) }));
  },

  async getUsers(): Promise<User[]> {
    return (await apiClient.get<User[]>("/api/users")).map(normalizeUser);
  },

  async getUnits(): Promise<Unit[]> {
    return apiClient.get<Unit[]>("/api/units");
  },

  async getUserById(id: string): Promise<User> {
    return normalizeUser(await apiClient.get<User>(`/api/users/${encodeURIComponent(id)}`));
  },

  async updateUser(id: string, updatedFields: Partial<User>): Promise<User> {
    return normalizeUser(await apiClient.patch<User>(`/api/users/${encodeURIComponent(id)}`, updatedFields));
  },

  async approveUser(id: string): Promise<{ message: string; user: User }> {
    return normalizeUserResult(await apiClient.post<{ message: string; user: User }>(`/api/users/${encodeURIComponent(id)}/approve`));
  },

  async rejectUser(id: string): Promise<{ message: string; user: User }> {
    return normalizeUserResult(await apiClient.post<{ message: string; user: User }>(`/api/users/${encodeURIComponent(id)}/reject`));
  },

  async suspendUser(id: string): Promise<{ message: string; user: User }> {
    return normalizeUserResult(await apiClient.post<{ message: string; user: User }>(`/api/users/${encodeURIComponent(id)}/suspend`));
  },

  async reactivateUser(id: string): Promise<{ message: string; user: User }> {
    return normalizeUserResult(await apiClient.post<{ message: string; user: User }>(`/api/users/${encodeURIComponent(id)}/reactivate`));
  },

  async resetPassword(id: string, temporaryPassword: string): Promise<{ message: string; user: User }> {
    return normalizeUserResult(await apiClient.post<{ message: string; user: User }>(`/api/users/${encodeURIComponent(id)}/reset-password`, { temporaryPassword }));
  },

  async changeRole(id: string, role: string): Promise<{ message: string; user: User }> {
    return normalizeUserResult(await apiClient.post<{ message: string; user: User }>(`/api/users/${encodeURIComponent(id)}/change-role`, { role: normalizeUserRole(role) }));
  },

  async updateMilitiaProfile(id: string, patch: Partial<Pick<User, "villageId" | "village" | "militiaCategory" | "forceStatus" | "position" | "joinedForceAt" | "note">>): Promise<User> {
    return normalizeUser(await apiClient.patch<User>(`/api/militia/users/${encodeURIComponent(id)}`, patch));
  },

  async changeUnit(id: string, unit: string): Promise<{ message: string; user: User }> {
    return normalizeUserResult(await apiClient.post<{ message: string; user: User }>(`/api/users/${encodeURIComponent(id)}/change-unit`, { unit, unitId: unit }));
  }
};
export default userService;
