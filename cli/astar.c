#include <stdio.h>
#include <stdlib.h>

#include "grid_input.h"

#define INF 9999

int ROWS,COLS;

char grid[MAX][MAX];

int gCost[MAX][MAX];
int visited[MAX][MAX];

int parentRow[MAX][MAX];
int parentCol[MAX][MAX];

int startRow,startCol;
int endRow,endCol;

int dr[] = {-1,1,0,0};
int dc[] = {0,0,-1,1};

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

int heuristic(int row,int col)
{
    return abs(endRow-row)+abs(endCol-col);
}

void initializeArrays()
{
    int i,j;

    for(i=0;i<ROWS;i++)
    {
        for(j=0;j<COLS;j++)
        {
            gCost[i][j]=INF;
            visited[i][j]=0;

            parentRow[i][j]=-1;
            parentCol[i][j]=-1;
        }
    }

    gCost[startRow][startCol]=0;
}

void findBestCell(int *bestRow,int *bestCol)
{
    int i,j;

    int bestF=INF;

    *bestRow=-1;
    *bestCol=-1;

    for(i=0;i<ROWS;i++)
    {
        for(j=0;j<COLS;j++)
        {
            if(!visited[i][j] &&
               grid[i][j]!='X')
            {
                int f=gCost[i][j]+heuristic(i,j);

                if(f<bestF)
                {
                    bestF=f;

                    *bestRow=i;
                    *bestCol=j;
                }
            }
        }
    }
}

void astar()
{
    int count;

    for(count=0;count<ROWS*COLS;count++)
    {
        int row,col;

        findBestCell(&row,&col);

        if(row==-1 || col==-1)
            break;

        visited[row][col]=1;

        if(row==endRow && col==endCol)
            return;

        int i;

        for(i=0;i<4;i++)
        {
            int newRow=row+dr[i];
            int newCol=col+dc[i];

            if(newRow>=0 &&
               newRow<ROWS &&
               newCol>=0 &&
               newCol<COLS)
            {
                if(grid[newRow][newCol]!='X' &&
                   !visited[newRow][newCol])
                {
                    int newCost=gCost[row][col]+1;

                    if(newCost<gCost[newRow][newCol])
                    {
                        gCost[newRow][newCol]=newCost;

                        parentRow[newRow][newCol]=row;
                        parentCol[newRow][newCol]=col;
                    }
                }
            }
        }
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

void printGrid()
{
    int i,j;

    printf("\nA* Shortest Path:\n\n");

    for(i=0;i<ROWS;i++)
    {
        for(j=0;j<COLS;j++)
        {
            printf("%c ",grid[i][j]);
        }

        printf("\n");
    }
}

int main()
{
    printf("====================================\n");
    printf(" DRONE DELIVERY PATH PLANNER\n");
    printf(" USING A* ALGORITHM\n");
    printf("====================================\n");

    inputGridSize();

    inputGrid();

    initializeArrays();

    astar();

    if(gCost[endRow][endCol]==INF)
    {
        printf("\nNo Path Found!\n");
        return 0;
    }

    markPath();

    printGrid();

    printf("\nShortest Distance = %d\n",
           gCost[endRow][endCol]);

    return 0;
}

