#include <stdio.h>

#include "grid_input.h"

#define INF 9999

int ROWS, COLS;

char grid[MAX][MAX];

int distance[MAX][MAX];
int visited[MAX][MAX];

int parentRow[MAX][MAX];
int parentCol[MAX][MAX];

int startRow, startCol;
int endRow, endCol;

int dr[] = {-1, 1, 0, 0};
int dc[] = {0, 0, -1, 1};

int dfsVisited[MAX][MAX];
int routeCount = 0;
int maxRoutes = 0;
char routeGrid[MAX][MAX];

void inputGridSize()
{
    printf("Enter number of rows: ");
    ROWS = readInt("the number of rows", 1, MAX);

    printf("Enter number of columns: ");
    COLS = readInt("the number of columns", 1, MAX);
}

void inputGrid()
{
    printf("\nEnter grid values:\n");
    printf("Use:\n");
    printf(". for free path\n");
    printf("X for obstacle\n");
    printf("S for start\n");
    printf("D for destination\n\n");

    readGrid(grid, ROWS, COLS, &startRow, &startCol, &endRow, &endCol);
}

void initializeArrays()
{
    int i, j;

    for(i = 0; i < ROWS; i++)
    {
        for(j = 0; j < COLS; j++)
        {
            distance[i][j] = INF;
            visited[i][j] = 0;

            parentRow[i][j] = -1;
            parentCol[i][j] = -1;
        }
    }

    distance[startRow][startCol] = 0;
}

void printGrid()
{
    int i, j;

    printf("\nShortest Path Grid:\n\n");

    for(i = 0; i < ROWS; i++)
    {
        for(j = 0; j < COLS; j++)
        {
            printf("%c ", grid[i][j]);
        }

        printf("\n");
    }
}

void findMinimumCell(int *minRow, int *minCol)
{
    int i, j;

    int min = INF;

    *minRow = -1;
    *minCol = -1;

    for(i = 0; i < ROWS; i++)
    {
        for(j = 0; j < COLS; j++)
        {
            if(visited[i][j] == 0 &&
               distance[i][j] < min &&
               grid[i][j] != 'X')
            {
                min = distance[i][j];

                *minRow = i;
                *minCol = j;
            }
        }
    }
}

void updateNeighbors(int row, int col)
{
    int i;

    for(i = 0; i < 4; i++)
    {
        int newRow = row + dr[i];
        int newCol = col + dc[i];

        if(newRow >= 0 &&
           newRow < ROWS &&
           newCol >= 0 &&
           newCol < COLS)
        {
            if(grid[newRow][newCol] != 'X' &&
               visited[newRow][newCol] == 0)
            {
                int newDistance = distance[row][col] + 1;

                if(newDistance < distance[newRow][newCol])
                {
                    distance[newRow][newCol] = newDistance;

                    parentRow[newRow][newCol] = row;
                    parentCol[newRow][newCol] = col;
                }
            }
        }
    }
}

void dijkstra()
{
    int count;

    for(count = 0; count < ROWS * COLS; count++)
    {
        int row, col;

        findMinimumCell(&row, &col);

        if(row == -1 || col == -1)
        {
            break;
        }

        visited[row][col] = 1;

        updateNeighbors(row, col);
    }
}

/* Walk the parent links back from the destination until the start. */
void markPath(void)
{
    int row = endRow;
    int col = endCol;
    int steps = 0;

    while (row != startRow || col != startCol)
    {
        int previousRow = parentRow[row][col];
        int previousCol = parentCol[row][col];

        /* Defensive: a broken chain must never loop or index out of bounds. */
        if (previousRow < 0 || previousCol < 0 || ++steps > ROWS * COLS)
            fail("could not rebuild the path.");

        if (grid[row][col] != 'D')
            grid[row][col] = '*';

        row = previousRow;
        col = previousCol;
    }
}

void copyGrid()
{
    int i,j;

    for(i=0;i<ROWS;i++)
    {
        for(j=0;j<COLS;j++)
        {
            routeGrid[i][j] = grid[i][j];
        }
    }
}

void printRouteGrid()
{
    int i,j;

    for(i=0;i<ROWS;i++)
    {
        for(j=0;j<COLS;j++)
        {
            printf("%c ", routeGrid[i][j]);
        }

        printf("\n");
    }
}

/*
 * Can the destination still be reached from (row, col) without crossing
 * the route built so far? Breadth-first search, O(ROWS * COLS).
 */
int canReachDestination(int row, int col)
{
    int seen[MAX][MAX] = {{0}};
    int queueRow[MAX * MAX], queueCol[MAX * MAX];
    int head = 0, tail = 0, i;

    seen[row][col] = 1;
    queueRow[tail] = row;
    queueCol[tail++] = col;

    while (head < tail)
    {
        int currentRow = queueRow[head];
        int currentCol = queueCol[head++];

        if (currentRow == endRow && currentCol == endCol)
            return 1;

        for (i = 0; i < 4; i++)
        {
            int newRow = currentRow + dr[i];
            int newCol = currentCol + dc[i];

            if (newRow >= 0 && newRow < ROWS && newCol >= 0 && newCol < COLS &&
                grid[newRow][newCol] != 'X' &&
                !dfsVisited[newRow][newCol] && !seen[newRow][newCol])
            {
                seen[newRow][newCol] = 1;
                queueRow[tail] = newRow;
                queueCol[tail++] = newCol;
            }
        }
    }

    return 0;
}

/*
 * List routes in depth-first order. A branch is entered only if it can still
 * reach the destination, so there are no dead-end searches: the work is
 * O(maxRoutes * (ROWS * COLS)^2) instead of exponential.
 */
void dfs(int row, int col, int steps)
{
    int i;

    if (routeCount >= maxRoutes)
        return;

    if (row == endRow && col == endCol)
    {
        routeCount++;

        printf("\nROUTE %d\n", routeCount);
        printf("Distance = %d\n\n", steps);
        printRouteGrid();

        return;
    }

    dfsVisited[row][col] = 1;

    for (i = 0; i < 4 && routeCount < maxRoutes; i++)
    {
        int newRow = row + dr[i];
        int newCol = col + dc[i];

        if (newRow >= 0 && newRow < ROWS && newCol >= 0 && newCol < COLS &&
            grid[newRow][newCol] != 'X' &&
            !dfsVisited[newRow][newCol] &&
            canReachDestination(newRow, newCol))
        {
            if (grid[newRow][newCol] != 'D')
                routeGrid[newRow][newCol] = '*';

            dfs(newRow, newCol, steps + 1);

            routeGrid[newRow][newCol] = grid[newRow][newCol];
        }
    }

    dfsVisited[row][col] = 0;
}

void showPossibleRoutes()
{
    int i, j;

    routeCount = 0;

    for (i = 0; i < ROWS; i++)
    {
        for (j = 0; j < COLS; j++)
            dfsVisited[i][j] = 0;
    }

    copyGrid();

    dfs(startRow, startCol, 0);
}

int main()
{
    printf("====================================\n");
    printf(" DRONE DELIVERY PATH PLANNER\n");
    printf(" USING DIJKSTRA ALGORITHM\n");
    printf("====================================\n");

    inputGridSize();

    inputGrid();

    printf("\nHow many possible routes do you want to see? ");
    maxRoutes = readInt("the number of routes", 0, 100);

    initializeArrays();

    dijkstra();

    if(distance[endRow][endCol] == INF)
    {
        printf("\nNo Path Found!\n");

        return 0;
    }

    printf("\n--- Showing up to %d route(s), depth-first order "
           "(not ranked by length) ---\n", maxRoutes);

    showPossibleRoutes();

    markPath();

    printGrid();

    printf("\nShortest Distance = %d\n",
           distance[endRow][endCol]);

    return 0;
}
