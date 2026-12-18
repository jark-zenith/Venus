import { useMemo } from "react";
import { listAssignablePeople, type AssignablePerson } from "@/lib/admin-api";
import { useAuth } from "@/lib/auth";
import { fetchCatalogueForEditing } from "@/lib/catalog";
import { useAsync } from "@/lib/useAsync";

export interface PeopleDirectory {
  people: AssignablePerson[];
  loading: boolean;
  nameOf: (userId: string | null | undefined) => string;
  find: (userId: string | null | undefined) => AssignablePerson | undefined;
}

/**
 * Owners, staff and verified freelancers who can join projects. Only project
 * managers may list them (list_assignable_people checks projects.manage);
 * anyone else sees neutral "Team member" labels.
 */
export function usePeople(): PeopleDirectory {
  const { can, user } = useAuth();
  const allowed = can("projects.manage");
  const state = useAsync(() => (allowed ? listAssignablePeople() : Promise.resolve([] as AssignablePerson[])), [allowed]);
  return useMemo(() => {
    const people = state.data ?? [];
    const byId = new Map(people.map((person) => [person.user_id, person]));
    return {
      people,
      loading: state.loading,
      find: (userId) => (userId ? byId.get(userId) : undefined),
      nameOf: (userId) => {
        if (!userId) return "Unassigned";
        const person = byId.get(userId);
        const label = person?.name || person?.email || "Team member";
        return userId === user?.id ? `${label} (you)` : label;
      },
    };
  }, [state.data, state.loading, user?.id]);
}

/** Service titles from the live catalogue, keyed by service_key. */
export function useServiceTitles(): (key: string | null | undefined) => string {
  const state = useAsync(() => fetchCatalogueForEditing(), []);
  return useMemo(() => {
    const titles = new Map((state.data ?? []).map((service) => [service.key, service.title]));
    return (key) => {
      if (!key) return "—";
      if (key === "other") return "Other / custom";
      return titles.get(key) ?? key.replace(/-/g, " ").replace(/^./, (letter) => letter.toUpperCase());
    };
  }, [state.data]);
}
