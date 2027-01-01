"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createToken, listTokens, revokeToken } from "./tokens-api";
import { type CreatedToken, type PersonalToken, toTokenSummary } from "./tokens-logic";

const TOKENS_KEY = ["personalTokens"] as const;

export function useTokens() {
  return useQuery({ queryKey: TOKENS_KEY, queryFn: listTokens });
}

/** Token thô trả về cho caller; cache danh sách chỉ nhận bản đã bỏ token, mutation cache bỏ ngay (`gcTime: 0` + `reset`). */
export const createTokenMutation = (qc: QueryClient) => ({
  mutationFn: createToken,
  gcTime: 0,
  onSuccess: (t: CreatedToken) => {
    qc.setQueryData<PersonalToken[]>(TOKENS_KEY, (old) => old && [toTokenSummary(t), ...old]);
  },
  // Cả khi lỗi: server có thể đã tạo xong mà phản hồi mất. Không await để token thô hiện ngay.
  onSettled: () => void qc.invalidateQueries({ queryKey: TOKENS_KEY }),
});

export const revokeTokenMutation = (qc: QueryClient) => ({
  mutationFn: revokeToken,
  onSettled: () => qc.invalidateQueries({ queryKey: TOKENS_KEY }),
});

export function useCreateToken() {
  return useMutation(createTokenMutation(useQueryClient()));
}

export function useRevokeToken() {
  return useMutation(revokeTokenMutation(useQueryClient()));
}
