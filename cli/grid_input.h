/*
 * Shared, validated grid input for the Drone Delivery Path Planner CLI.
 * Header-only so that "gcc cli/astar.c -o astar" keeps working.
 */
#ifndef GRID_INPUT_H
#define GRID_INPUT_H

#include <ctype.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>

#define MAX 20

/* Print an error and stop. Used for any input we cannot safely work with. */
static void fail(const char *message)
{
    fflush(stdout);
    fprintf(stderr, "\nError: %s\n", message);
    exit(EXIT_FAILURE);
}

/* Read one whole-number token and require it to lie in [min, max]. */
static int readInt(const char *what, int min, int max)
{
    char token[32];
    char message[128];
    char *end;
    long value;
    int next;

    if (scanf("%31s", token) != 1)
    {
        snprintf(message, sizeof message, "input ended before %s was given.", what);
        fail(message);
    }

    /* A token longer than the buffer must not be silently split in two. */
    next = getchar();

    errno = 0;
    value = strtol(token, &end, 10);

    if (*end != '\0' || end == token || errno != 0 ||
        (next != EOF && !isspace(next)) || value < min || value > max)
    {
        snprintf(message, sizeof message,
                 "%s must be a whole number from %d to %d.", what, min, max);
        fail(message);
    }

    if (next != EOF)
        ungetc(next, stdin);

    return (int)value;
}

/*
 * Read rows x cols cells. Accepts S, D, X (either case) and '.', and
 * requires exactly one S and exactly one D.
 */
static void readGrid(char grid[MAX][MAX], int rows, int cols,
                     int *startRow, int *startCol, int *endRow, int *endCol)
{
    int i, j, next;
    int starts = 0, ends = 0;
    char cell;

    for (i = 0; i < rows; i++)
    {
        for (j = 0; j < cols; j++)
        {
            if (scanf(" %c", &cell) != 1)
                fail("input ended before the grid was complete.");

            cell = (char)toupper((unsigned char)cell);

            if (cell != '.' && cell != 'X' && cell != 'S' && cell != 'D')
                fail("grid cells must be '.', 'X', 'S' or 'D'.");

            if (cell == 'S')
            {
                *startRow = i;
                *startCol = j;
                starts++;
            }

            if (cell == 'D')
            {
                *endRow = i;
                *endCol = j;
                ends++;
            }

            grid[i][j] = cell;
        }
    }

    /* Nothing but blank space may follow the last cell on its line. */
    while ((next = getchar()) != EOF && next != '\n')
    {
        if (!isspace(next))
            fail("the grid has more cells than the size you entered.");
    }

    if (starts != 1)
        fail("the grid needs exactly one start cell 'S'.");

    if (ends != 1)
        fail("the grid needs exactly one destination cell 'D'.");
}

#endif
