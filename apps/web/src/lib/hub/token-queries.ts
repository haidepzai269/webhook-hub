"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createToken, listTokens, revokeToken } from "./tokens-api";
import { type PersonalToken, toTokenSummary } from "./tokens-logic";

const TOKENS_KEY = ["personalTokens"] as const;

export function useTokens() {
  return useQuery({ queryKey: TOKENS_KEY, queryFn: listTokens });
}

/** Token thô trả về cho caller; cache danh sách chỉ nhận bản đã bỏ token, mutation cache bỏ ngay (`gcTime: 0` + `reset`). */
export function useCreateToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createToken,
    gcTime: 0,
    onSuccess: (t) => {
      qc.setQueryData<PersonalToken[]>(TOKENS_KEY, (old) => old && [toTokenSummary(t), ...old]);
      void qc.invalidateQueries({ queryKey: TOKENS_KEY });
    },
  });
}

export function useRevokeToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: revokeToken,
    onSuccess: () => qc.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}
