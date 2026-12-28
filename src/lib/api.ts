export type Participant = {
  id: string;
  nickname: string;
  createdAt: string;
  updatedAt: string;
};

export type Board = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  creator: {
    id: string;
    nickname: string;
  };
  _count: {
    members: number;
  };
};

export type ElementType = "rectangle" | "circle" | "line" | "text";

export type ElementData = {
  x: number;
  y: number;
  width?: number;
  height?: number;
  radius?: number;
  points?: number[];
  text?: string;
  stroke: string;
  fill: string;
  strokeWidth: number;
};

export type BoardElement = {
  id: string;
  boardId: string;
  createdById: string;
  type: ElementType;
  data: ElementData;
  revision: number;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type BoardAction = {
  id: string;
  sequence: number;
  actorId: string;
  elementId: string;
  type: string;
  title: string;
  status: string;
  redoAvailable: boolean;
  relatedActionId: string | null;
  createdAt: string;
  actor: {
    nickname: string;
  };
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join(", ")
      : data?.message;

    throw new Error(
      typeof message === "string"
        ? message
        : `Request failed (${response.status})`,
    );
  }

  return data as T;
}

// Participants

export function createParticipant(nickname: string) {
  return request<Participant>("/participants", {
    method: "POST",
    body: JSON.stringify({ nickname }),
  });
}

export function getParticipant(id: string) {
  return request<Participant>(`/participants/${id}`);
}

export function updateParticipant(id: string, nickname: string) {
  return request<Participant>(`/participants/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ nickname }),
  });
}

// Boards

export function getBoards() {
  return request<Board[]>("/boards");
}

export function createBoard(name: string, participantId: string) {
  return request<Board>("/boards", {
    method: "POST",
    body: JSON.stringify({ name, participantId }),
  });
}

export function joinBoard(boardId: string, participantId: string) {
  return request<Board>(`/boards/${boardId}/join`, {
    method: "POST",
    body: JSON.stringify({ participantId }),
  });
}

// Drawing elements

export function getBoardElements(boardId: string) {
  return request<BoardElement[]>(`/boards/${boardId}/elements`);
}

export function createBoardElement(
  boardId: string,
  input: {
    id: string;
    participantId: string;
    type: ElementType;
    data: ElementData;
  },
) {
  return request<BoardElement>(`/boards/${boardId}/elements`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateBoardElement(
  boardId: string,
  elementId: string,
  input: {
    participantId: string;
    revision: number;
    data: ElementData;
  },
) {
  return request<BoardElement>(`/boards/${boardId}/elements/${elementId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteBoardElement(
  boardId: string,
  elementId: string,
  participantId: string,
  revision: number,
) {
  return request<{ success: boolean; id: string; revision: number }>(
    `/boards/${boardId}/elements/${elementId}?participantId=${encodeURIComponent(participantId)}&revision=${revision}`,
    {
      method: "DELETE",
    },
  );
}

// Action history

export function getBoardHistory(boardId: string, participantId: string) {
  return request<BoardAction[]>(
    `/boards/${boardId}/history?participantId=${encodeURIComponent(participantId)}`,
  );
}

export function undoBoardAction(boardId: string, participantId: string) {
  return request<{ success: boolean }>(`/boards/${boardId}/history/undo`, {
    method: "POST",
    body: JSON.stringify({ participantId }),
  });
}

export function redoBoardAction(boardId: string, participantId: string) {
  return request<{ success: boolean }>(`/boards/${boardId}/history/redo`, {
    method: "POST",
    body: JSON.stringify({ participantId }),
  });
}
