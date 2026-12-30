/*
 * Binary min-heap for grid searches.
 * Order: key, then tie, then insertion order, so results are deterministic
 * and match web/script.js.
 */
#ifndef MIN_HEAP_H
#define MIN_HEAP_H

#include "grid_input.h"

/* With lazy deletion a cell is pushed at most once per incoming edge. */
#define HEAP_CAPACITY (4 * MAX * MAX + 1)

typedef struct
{
    int key, tie, seq;
    int row, col;
} HeapNode;

typedef struct
{
    HeapNode nodes[HEAP_CAPACITY];
    int size;
    int nextSeq;
} MinHeap;

static void heapClear(MinHeap *heap)
{
    heap->size = 0;
    heap->nextSeq = 0;
}

static int heapLess(const HeapNode *a, const HeapNode *b)
{
    if (a->key != b->key)
        return a->key < b->key;

    if (a->tie != b->tie)
        return a->tie < b->tie;

    return a->seq < b->seq;
}

/* O(log n) */
static void heapPush(MinHeap *heap, int key, int tie, int row, int col)
{
    HeapNode node;
    int i;

    if (heap->size >= HEAP_CAPACITY)
        fail("internal error: priority queue is full.");

    node.key = key;
    node.tie = tie;
    node.seq = heap->nextSeq++;
    node.row = row;
    node.col = col;

    /* Sift up. */
    for (i = heap->size++; i > 0; i = (i - 1) / 2)
    {
        if (!heapLess(&node, &heap->nodes[(i - 1) / 2]))
            break;

        heap->nodes[i] = heap->nodes[(i - 1) / 2];
    }

    heap->nodes[i] = node;
}

/* Remove the smallest node into *out. Returns 0 if the heap is empty. O(log n) */
static int heapPop(MinHeap *heap, HeapNode *out)
{
    HeapNode last;
    int i = 0;
    int child;

    if (heap->size == 0)
        return 0;

    *out = heap->nodes[0];
    last = heap->nodes[--heap->size];

    /* Sift down. */
    while ((child = 2 * i + 1) < heap->size)
    {
        if (child + 1 < heap->size &&
            heapLess(&heap->nodes[child + 1], &heap->nodes[child]))
            child++;

        if (!heapLess(&heap->nodes[child], &last))
            break;

        heap->nodes[i] = heap->nodes[child];
        i = child;
    }

    heap->nodes[i] = last;

    return 1;
}

#endif
