export const ROLES = ["student", "hotel_staff", "hotel_owner", "mealvest_admin", "university_ambassador", "team_member", "support_agent"] as const;
export type Role = (typeof ROLES)[number];
